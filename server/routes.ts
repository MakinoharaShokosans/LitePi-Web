/**
 * HTTP handlers behind `/api/*`.
 *
 * Each handler translates one console action into pi RPC commands for one session
 * and returns the JSON body the browser expects. Nothing here holds session state:
 * the pi child process of that session is the single source of truth, and the pool
 * decides which child a request talks to.
 */

import { access } from "node:fs/promises";
import { basename } from "node:path";
import type {
	BootstrapPayload,
	CommandInfo,
	CompactionRecord,
	FileEntry,
	ModelChoice,
	PiMessage,
	ProjectSessions,
	ProviderInput,
	ProviderProbe,
	ProviderSnapshot,
	SessionState,
	SessionStats,
	ThinkingLevel,
	WorkspaceInfo,
} from "../shared/types.ts";
import type { BridgeConfig } from "./config.ts";

/** The slice of pi's session entries this bridge reads: only compaction seams matter. */
interface RawSessionEntry {
	type?: string;
	timestamp?: string;
	summary?: string;
	tokensBefore?: number;
}
import { inlineFile, listFiles, type InlinedFile } from "./files.ts";
import { HttpError } from "./http-error.ts";
import {
	describeProviders,
	probeProvider,
	removeProvider,
	saveProvider,
	saveProviderKey,
	signOutProvider,
} from "./providers.ts";
import { appendSessionName, deleteSessionFile, listProjects } from "./sessions.ts";
import { resolveWorkspacePath, type SessionPool } from "./session-pool.ts";

const MAX_IMAGES = 8;
const MAX_IMAGE_BASE64_CHARS = 8_000_000;
/** Files a single prompt may inline; each is already size-capped by `inlineFile`. */
const MAX_INLINED_FILES = 8;

interface RawModel {
	provider: string;
	id: string;
	name?: string;
	contextWindow?: number;
	reasoning?: boolean;
}

interface RawSessionState {
	sessionId: string;
	sessionFile?: string;
	sessionName?: string;
	model?: RawModel;
	thinkingLevel: ThinkingLevel;
	isStreaming: boolean;
	isCompacting: boolean;
	autoCompactionEnabled: boolean;
	messageCount: number;
	pendingMessageCount: number;
}

interface RawImage {
	type: "image";
	data: string;
	mimeType: string;
}

export interface BridgeContext {
	config: BridgeConfig;
	pool: SessionPool;
}

/** One browser request, already resolved to the session it acts on. */
export interface BridgeRequest {
	/** Working directory the browser is acting on; still needed to open a workspace. */
	cwd: string;
	/** Session file the browser is painting, from the `X-Pi-Session` header. */
	session?: string;
	body: Record<string, unknown>;
}

/** A new pi session only writes its file once the first entry exists. */
async function requireSessionFile(path: string): Promise<void> {
	const exists = await access(path).then(
		() => true,
		() => false,
	);
	if (!exists) throw HttpError.notFound("this session has no file yet: it is written by the first message");
}

/** Validates the prompt's image payload at the wire boundary. */
function toImages(value: unknown): RawImage[] {
	if (value === undefined) return [];
	if (!Array.isArray(value)) throw HttpError.badRequest("images must be an array");
	if (value.length > MAX_IMAGES) throw HttpError.badRequest(`at most ${MAX_IMAGES} images per prompt`);

	return value.map((item: unknown) => {
		if (typeof item !== "object" || item === null) throw HttpError.badRequest("an image must be an object");
		const { data, mimeType } = item as { data?: unknown; mimeType?: unknown };
		if (typeof data !== "string" || data.length === 0) throw HttpError.badRequest("an image needs base64 data");
		if (data.length > MAX_IMAGE_BASE64_CHARS) throw HttpError.tooLarge("an image is too large");
		if (typeof mimeType !== "string" || !mimeType.startsWith("image/")) {
			throw HttpError.badRequest("an image needs an image/* mimeType");
		}
		return { type: "image", data, mimeType };
	});
}

/** Validates the prompt's `files` field: workspace-relative paths to inline. */
function toFilePaths(value: unknown): string[] {
	if (value === undefined) return [];
	if (!Array.isArray(value)) throw HttpError.badRequest("files must be an array");
	if (value.length > MAX_INLINED_FILES) throw HttpError.badRequest(`at most ${MAX_INLINED_FILES} files per prompt`);

	return value.map((item: unknown) => {
		if (typeof item !== "string" || item.trim().length === 0) throw HttpError.badRequest("a file needs a path");
		return item;
	});
}

/**
 * Turns inlined files into prompt text, in the same `<file>` shape pi's own CLI
 * uses for `@file` arguments, so the model sees one consistent format.
 */
function inlineToText(file: InlinedFile): { text: string; image?: RawImage } {
	if (file.kind === "image") {
		const image: RawImage = { type: "image", data: file.image.data, mimeType: file.image.mimeType };
		return { text: `<file name="${file.path}"></file>`, image };
	}
	return { text: `<file name="${file.path}">\n${file.text}\n</file>` };
}

function toModelChoice(model: RawModel): ModelChoice {
	return {
		provider: model.provider,
		id: model.id,
		name: model.name ?? model.id,
		api: "rpc",
		contextWindow: model.contextWindow ?? 0,
		reasoning: model.reasoning ?? false,
	};
}

function toSessionState(state: RawSessionState): SessionState {
	return {
		sessionId: state.sessionId,
		...(state.sessionFile !== undefined ? { sessionFile: state.sessionFile } : {}),
		...(state.sessionName !== undefined ? { sessionName: state.sessionName } : {}),
		...(state.model !== undefined ? { model: toModelChoice(state.model) } : {}),
		thinkingLevel: state.thinkingLevel,
		isStreaming: state.isStreaming,
		isCompacting: state.isCompacting,
		autoCompactionEnabled: state.autoCompactionEnabled,
		messageCount: state.messageCount,
		pendingMessageCount: state.pendingMessageCount,
	};
}

/** Everything the console needs to paint one session. */
export async function bootstrap(
	context: BridgeContext,
	cwd: string,
	session?: string,
): Promise<BootstrapPayload> {
	const entry = await context.pool.open(cwd, session);
	const { pi } = entry;
	const [rawState, stats, messages, models, thinkingLevels, entries] = await Promise.all([
		pi.send<RawSessionState>({ type: "get_state" }),
		pi.send<SessionStats>({ type: "get_session_stats" }),
		pi.send<{ messages: PiMessage[] }>({ type: "get_messages" }),
		pi.send<{ models: RawModel[] }>({ type: "get_available_models" }),
		pi.send<{ levels: ThinkingLevel[] }>({ type: "get_available_thinking_levels" }),
		// Older pi builds have no `get_entries`; losing the compaction seams is not a failure.
		pi.send<{ entries: RawSessionEntry[] }>({ type: "get_entries" })
			.then((payload) => payload.entries)
			.catch(() => [] as RawSessionEntry[]),
	]);
	const commands = await pi
		.send<{ commands: CommandInfo[] }>({ type: "get_commands" })
		.then((payload) => payload.commands)
		.catch(() => []);

	return {
		project: { cwd: entry.cwd, name: basename(entry.cwd) || entry.cwd },
		workspaces: context.pool.list(),
		projects: await listProjects(context.config.agentDir),
		state: toSessionState(rawState),
		models: models.models.map(toModelChoice),
		thinkingLevels: thinkingLevels.levels,
		commands,
		stats,
		messages: messages.messages,
		compactions: compactionsFrom(entries),
	};
}

/** pi's compaction entries are the only record of where the context was folded. */
function compactionsFrom(entries: RawSessionEntry[]): CompactionRecord[] {
	return entries.flatMap((entry) => {
		if (entry.type !== "compaction" || entry.summary === undefined) return [];
		const at = entry.timestamp === undefined ? Number.NaN : Date.parse(entry.timestamp);
		if (Number.isNaN(at)) return [];
		return [
			{
				at,
				summary: entry.summary,
				...(entry.tokensBefore !== undefined ? { tokensBefore: entry.tokensBefore } : {}),
			},
		];
	});
}

export async function sessions(context: BridgeContext): Promise<{ projects: ProjectSessions[] }> {
	return { projects: await listProjects(context.config.agentDir) };
}

export async function workspaces(context: BridgeContext): Promise<{ workspaces: WorkspaceInfo[] }> {
	return { workspaces: context.pool.list() };
}

/** Opens a workspace: starts the pi process of its newest session and paints it. */
export async function openWorkspace(
	context: BridgeContext,
	request: BridgeRequest,
): Promise<BootstrapPayload> {
	const path = typeof request.body.path === "string" ? request.body.path : "";
	return bootstrap(context, await resolveWorkspacePath(path));
}

/** Stops every pi process of one workspace; the console keeps it as a remembered entry. */
export async function closeWorkspace(
	context: BridgeContext,
	request: BridgeRequest,
): Promise<{ workspaces: WorkspaceInfo[] }> {
	await context.pool.closeWorkspace(request.cwd);
	return { workspaces: context.pool.list() };
}

/** Drops a workspace from the console's list for good. */
export async function forgetWorkspace(
	context: BridgeContext,
	request: BridgeRequest,
): Promise<{ workspaces: WorkspaceInfo[] }> {
	await context.pool.forget(request.cwd);
	return { workspaces: context.pool.list() };
}

/** The `@` completion list; it needs a directory, not a pi process. */
export async function files(request: BridgeRequest): Promise<{ files: FileEntry[]; truncated: boolean }> {
	return listFiles(await resolveWorkspacePath(request.cwd));
}

export async function prompt(context: BridgeContext, request: BridgeRequest): Promise<{ ok: true }> {
	const message = typeof request.body.message === "string" ? request.body.message : "";
	const images = toImages(request.body.images);
	const paths = toFilePaths(request.body.files);
	if (message.trim().length === 0 && images.length === 0 && paths.length === 0) {
		throw HttpError.badRequest("message is required");
	}

	const behavior = request.body.behavior === "steer" || request.body.behavior === "followUp"
		? request.body.behavior
		: undefined;
	const entry = await context.pool.open(request.cwd, request.session);

	// Reading the files needs the resolved workspace root, which `open` just settled.
	const inlined = await Promise.all(paths.map((path) => inlineFile(entry.cwd, path)));
	const parts = inlined.map(inlineToText);
	const text = [message.trim(), ...parts.map((part) => part.text)].filter((part) => part.length > 0).join("\n\n");
	const allImages = [...images, ...parts.flatMap((part) => (part.image === undefined ? [] : [part.image]))];
	if (allImages.length > MAX_IMAGES) throw HttpError.badRequest(`at most ${MAX_IMAGES} images per prompt`);

	await entry.pi.send({
		type: "prompt",
		message: text,
		...(allImages.length > 0 ? { images: allImages } : {}),
		...(behavior !== undefined ? { streamingBehavior: behavior } : {}),
	});
	return { ok: true };
}

export async function abort(context: BridgeContext, request: BridgeRequest): Promise<{ ok: true }> {
	const entry = await context.pool.open(request.cwd, request.session);
	await entry.pi.send({ type: "abort" });
	return { ok: true };
}

/** Drops every queued steer and follow-up message for one workspace. */
export async function clearQueue(context: BridgeContext, request: BridgeRequest): Promise<{ ok: true }> {
	const entry = await context.pool.open(request.cwd, request.session);
	await entry.pi.send({ type: "clear_queue" });
	return { ok: true };
}

export async function setModel(context: BridgeContext, request: BridgeRequest): Promise<ModelChoice> {
	const provider = typeof request.body.provider === "string" ? request.body.provider : "";
	const id = typeof request.body.id === "string" ? request.body.id : "";
	if (provider.length === 0 || id.length === 0) throw HttpError.badRequest("provider and id are required");

	const entry = await context.pool.open(request.cwd, request.session);
	await entry.pi.send({ type: "set_model", provider, modelId: id });
	const state = await entry.pi.send<RawSessionState>({ type: "get_state" });
	if (state.model === undefined) throw new Error("pi reported no active model after the switch");
	return toModelChoice(state.model);
}

export async function setThinking(context: BridgeContext, request: BridgeRequest): Promise<{ ok: true }> {
	const level = request.body.level;
	if (typeof level !== "string") throw HttpError.badRequest("level is required");
	const entry = await context.pool.open(request.cwd, request.session);
	await entry.pi.send({ type: "set_thinking_level", level });
	return { ok: true };
}

export async function compact(context: BridgeContext, request: BridgeRequest): Promise<{ ok: true }> {
	const entry = await context.pool.open(request.cwd, request.session);
	await entry.pi.send({ type: "compact" });
	return { ok: true };
}

export async function sessionState(
	context: BridgeContext,
	request: BridgeRequest,
): Promise<{ state: SessionState; stats: SessionStats }> {
	const entry = await context.pool.open(request.cwd, request.session);
	const [rawState, stats] = await Promise.all([
		entry.pi.send<RawSessionState>({ type: "get_state" }),
		entry.pi.send<SessionStats>({ type: "get_session_stats" }),
	]);
	return { state: toSessionState(rawState), stats };
}

/** Starts a new conversation in a process of its own, so other sessions keep running. */
export async function newSession(
	context: BridgeContext,
	request: BridgeRequest,
): Promise<BootstrapPayload> {
	const entry = await context.pool.fresh(request.cwd);
	context.pool.notify({ type: "sessions_changed", workspace: entry.cwd });
	return bootstrap(context, entry.cwd, entry.sessionFile);
}

/**
 * Renames a session. A session that has a process is renamed through it so its
 * in-memory title follows; any other session gets a `session_info` entry, which
 * is the same record pi writes itself.
 */
export async function renameSession(
	context: BridgeContext,
	request: BridgeRequest,
): Promise<{ projects: ProjectSessions[] }> {
	const path = typeof request.body.path === "string" ? request.body.path : "";
	const name = typeof request.body.name === "string" ? request.body.name.trim() : "";
	if (path.length === 0 || name.length === 0) throw HttpError.badRequest("path and name are required");

	const entry = context.pool.get(path);
	if (entry !== undefined) {
		await entry.pi.send({ type: "set_session_name", name });
		return { projects: await listProjects(context.config.agentDir) };
	}

	await requireSessionFile(path);
	await appendSessionName(context.config.agentDir, path, name);
	return { projects: await listProjects(context.config.agentDir) };
}

/** Stops one session's process and leaves the session file alone. */
export async function stopSession(
	context: BridgeContext,
	request: BridgeRequest,
): Promise<{ workspaces: WorkspaceInfo[] }> {
	const path = typeof request.body.path === "string" ? request.body.path : "";
	if (path.length === 0) throw HttpError.badRequest("path is required");
	await context.pool.close(path);
	return { workspaces: context.pool.list() };
}

/** Deletes a session file; a process still holding it is stopped first. */
export async function deleteSession(
	context: BridgeContext,
	request: BridgeRequest,
): Promise<{ projects: ProjectSessions[] }> {
	const path = typeof request.body.path === "string" ? request.body.path : "";
	if (path.length === 0) throw HttpError.badRequest("path is required");

	const entry = context.pool.get(path);
	if (entry !== undefined) {
		await context.pool.close(path);
		context.pool.notify({ type: "sessions_changed", workspace: entry.cwd });
	}

	await requireSessionFile(path);
	await deleteSessionFile(context.config.agentDir, path);
	return { projects: await listProjects(context.config.agentDir) };
}

/** Extension UI requests are answered on the session that raised them. */
export async function extensionUi(context: BridgeContext, request: BridgeRequest): Promise<{ ok: true }> {
	const id = typeof request.body.id === "string" ? request.body.id : "";
	if (id.length === 0) throw HttpError.badRequest("id is required");

	const session = typeof request.body.session === "string" ? request.body.session : request.session;
	const entry = context.pool.get(session);
	if (entry === undefined) throw HttpError.conflict("that session is not open any more");

	if (request.body.cancelled === true) {
		await entry.pi.write({ type: "extension_ui_response", id, cancelled: true });
	} else if (typeof request.body.confirmed === "boolean") {
		await entry.pi.write({ type: "extension_ui_response", id, confirmed: request.body.confirmed });
	} else if (typeof request.body.value === "string") {
		await entry.pi.write({ type: "extension_ui_response", id, value: request.body.value });
	} else {
		throw HttpError.badRequest("response needs value, confirmed or cancelled");
	}
	return { ok: true };
}

/** Validates the provider payload at the wire boundary; the file rules live in `providers.ts`. */
function toProviderInput(body: Record<string, unknown>): ProviderInput {
	const models = Array.isArray(body.models) ? body.models : [];
	return {
		id: typeof body.id === "string" ? body.id : "",
		...(typeof body.name === "string" ? { name: body.name } : {}),
		baseUrl: typeof body.baseUrl === "string" ? body.baseUrl : "",
		api: typeof body.api === "string" ? body.api : "",
		...(typeof body.apiKey === "string" ? { apiKey: body.apiKey } : {}),
		models: models.map((item: unknown) => {
			if (typeof item !== "object" || item === null) return { id: "" };
			const record = item as Record<string, unknown>;
			return {
				id: typeof record.id === "string" ? record.id : "",
				...(typeof record.name === "string" ? { name: record.name } : {}),
				...(typeof record.contextWindow === "number" ? { contextWindow: record.contextWindow } : {}),
				...(typeof record.maxTokens === "number" ? { maxTokens: record.maxTokens } : {}),
				...(record.reasoning === true ? { reasoning: true } : {}),
				...(record.image === true ? { image: true } : {}),
			};
		}),
	};
}

/** Providers and their keys; the session's pi process supplies what it actually loaded. */
export async function providers(
	context: BridgeContext,
	request: BridgeRequest,
): Promise<ProviderSnapshot> {
	const entry = context.pool.get(request.session);
	const live =
		entry === undefined
			? []
			: await entry.pi
					.send<{ models: RawModel[] }>({ type: "get_available_models" })
					.then((payload) => payload.models.map((model) => ({ provider: model.provider })))
					.catch(() => []);
	return describeProviders(context.config.agentDir, live);
}

export async function saveProviderConfig(
	context: BridgeContext,
	request: BridgeRequest,
): Promise<ProviderSnapshot> {
	await saveProvider(context.config.agentDir, toProviderInput(request.body));
	return providers(context, request);
}

export async function removeProviderConfig(
	context: BridgeContext,
	request: BridgeRequest,
): Promise<ProviderSnapshot> {
	await removeProvider(context.config.agentDir, typeof request.body.id === "string" ? request.body.id : "");
	return providers(context, request);
}

/** Writes or clears an `auth.json` credential; `clear: true` removes it. */
export async function saveProviderKeyConfig(
	context: BridgeContext,
	request: BridgeRequest,
): Promise<ProviderSnapshot> {
	const provider = typeof request.body.provider === "string" ? request.body.provider : "";
	const clear = request.body.clear === true;
	const key = typeof request.body.key === "string" ? request.body.key : "";
	await saveProviderKey(context.config.agentDir, provider, clear ? null : key);
	return providers(context, request);
}

/** Removes an `auth.json` credential, including an account login. */
export async function signOutProviderConfig(
	context: BridgeContext,
	request: BridgeRequest,
): Promise<ProviderSnapshot> {
	const provider = typeof request.body.provider === "string" ? request.body.provider : "";
	await signOutProvider(context.config.agentDir, provider);
	return providers(context, request);
}

/** One read-only reachability check against a saved provider's `baseUrl`. */
export async function probeProviderConfig(
	context: BridgeContext,
	request: BridgeRequest,
): Promise<ProviderProbe> {
	const provider = typeof request.body.provider === "string" ? request.body.provider : "";
	return probeProvider(context.config.agentDir, provider);
}

/**
 * Restarts the session's pi process so it re-reads `models.json` and `auth.json`,
 * then puts the model and thinking level back. A restart drops the child's memory,
 * and nothing else: the session is on disk and comes back through `--session`.
 */
export async function reloadModels(
	context: BridgeContext,
	request: BridgeRequest,
): Promise<BootstrapPayload> {
	const entry = await context.pool.open(request.cwd, request.session);
	const before = await entry.pi.send<RawSessionState>({ type: "get_state" });
	await context.pool.close(entry.sessionFile);
	const fresh = await context.pool.open(entry.cwd, entry.sessionFile);

	if (before.model !== undefined) {
		await fresh.pi
			.send({ type: "set_model", provider: before.model.provider, modelId: before.model.id })
			.catch(() => undefined);
	}
	await fresh.pi.send({ type: "set_thinking_level", level: before.thinkingLevel }).catch(() => undefined);

	return bootstrap(context, fresh.cwd, fresh.sessionFile);
}
