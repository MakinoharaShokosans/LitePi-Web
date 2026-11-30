import { access } from "node:fs/promises";
import { basename } from "node:path";
import type {
	BootstrapPayload,
	CommandInfo,
	CompactionRecord,
	DiffPayload,
	MessagePage,
	ModelChoice,
	PiMessage,
	ProjectSessions,
	QueueMode,
	SessionState,
	SessionStats,
	ThinkingLevel,
	WorkspaceInfo,
} from "../../shared/types.ts";
import { diffFiles, restoreFiles } from "../diff.ts";
import { inlineFile, type InlinedFile } from "../files.ts";
import { HttpError } from "../http-error.ts";
import { resolveWorkspacePath, type SessionEntry } from "../session-pool.ts";
import {
	appendSessionName,
	deleteSessionFile,
	forkSessionFile,
	latestSession,
	listProjects,
	readTranscript,
	transcriptPage,
	type SessionTranscript,
} from "../sessions.ts";
import type { BridgeContext, BridgeRequest } from "./context.ts";

/** The slice of pi's session entries this bridge reads: only compaction seams matter. */
interface RawSessionEntry {
	type?: string;
	timestamp?: string;
	summary?: string;
	tokensBefore?: number;
}

const MAX_IMAGES = 8;
const MAX_IMAGE_BASE64_CHARS = 8_000_000;
/** Files a single prompt may inline; each is already size-capped by `inlineFile`. */
const MAX_INLINED_FILES = 8;
/** Messages one bootstrap or one `/api/messages` page carries; older ones are paged. */
const PAGE_SIZE = 30;
const MAX_PAGE_SIZE = 100;

export interface RawModel {
	provider: string;
	id: string;
	name?: string;
	contextWindow?: number;
	reasoning?: boolean;
}

export interface RawSessionState {
	sessionId: string;
	sessionFile?: string;
	sessionName?: string;
	model?: RawModel;
	thinkingLevel: ThinkingLevel;
	isStreaming: boolean;
	isCompacting: boolean;
	autoCompactionEnabled: boolean;
	steeringMode?: QueueMode;
	followUpMode?: QueueMode;
	messageCount: number;
	pendingMessageCount: number;
}

interface RawImage {
	type: "image";
	data: string;
	mimeType: string;
}

/** True when the session already has a file on disk; a session pi has not written one has none. */
async function hasSessionFile(path: string): Promise<boolean> {
	return access(path).then(
		() => true,
		() => false,
	);
}

/** A session with neither a process nor a file has nothing a rename could write to. */
async function requireSessionFile(path: string): Promise<void> {
	if (!(await hasSessionFile(path))) {
		throw HttpError.notFound("this session has no file yet: it is written by the first message");
	}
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
		...(state.steeringMode !== undefined ? { steeringMode: state.steeringMode } : {}),
		...(state.followUpMode !== undefined ? { followUpMode: state.followUpMode } : {}),
		messageCount: state.messageCount,
		pendingMessageCount: state.pendingMessageCount,
	};
}

/**
 * Everything the console needs to paint one session.
 *
 * This is the read-only paint: a session with a process is asked for its state, and a
 * session without one is read from its file. Nothing here starts a pi process, so opening
 * the console costs nothing; `openSession`, `newSession` and `prompt` are what start one.
 */
/** What the installed pi offers: the parts of a bootstrap that outlive one session. */
interface Capabilities {
	models: ModelChoice[];
	thinkingLevels: ThinkingLevel[];
	commands: CommandInfo[];
}

const NO_CAPABILITIES: Capabilities = { models: [], thinkingLevels: [], commands: [] };

/**
 * The model, thinking and command lists, remembered per agent directory.
 *
 * A stopped session has no process to ask (#1), yet the console needs those lists before the
 * first message: the command completion would otherwise advertise `/` and then answer with
 * nothing. This is the machine's configuration, not a conversation's state, so the last
 * process that answered serves every session in that directory.
 */
const capabilities = new Map<string, Capabilities>();

/** Remembers what a live process reported; an empty answer never erases a known one. */
function rememberCapabilities(agentDir: string, value: Capabilities): void {
	if (value.models.length === 0 && value.commands.length === 0) return;
	capabilities.set(agentDir, value);
}

/** The last lists this directory's pi reported, or empty ones before anything has run. */
function capabilitiesOf(agentDir: string): Capabilities {
	return capabilities.get(agentDir) ?? NO_CAPABILITIES;
}

export async function bootstrap(
	context: BridgeContext,
	cwd: string,
	session?: string,
): Promise<BootstrapPayload> {
	const live = context.pool.get(session);
	if (live !== undefined) return liveBootstrap(context, live);

	const resolvedCwd = await resolveWorkspacePath(cwd);
	const chosen = session ?? (await resumeSession(context, resolvedCwd));
	if (chosen === undefined) return emptyBootstrap(context, resolvedCwd);
	// The resumed session may be the one a process is already working on; if so it is live.
	const resumed = context.pool.get(chosen);
	if (resumed !== undefined) return liveBootstrap(context, resumed);
	await context.pool.rememberSession(resolvedCwd, chosen);
	return stoppedBootstrap(context, resolvedCwd, chosen);
}

/** Paints a session that has a process: its own state is the source of truth. */
async function liveBootstrap(context: BridgeContext, entry: SessionEntry): Promise<BootstrapPayload> {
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
	await context.pool.rememberSession(entry.cwd, entry.sessionFile);

	// A long conversation is painted from its newest page; older ones come from the file.
	const start = Math.max(0, messages.messages.length - PAGE_SIZE);
	const offered = {
		models: models.models.map(toModelChoice),
		thinkingLevels: thinkingLevels.levels,
		commands,
	};
	rememberCapabilities(context.config.agentDir, offered);
	return {
		project: { cwd: entry.cwd, name: basename(entry.cwd) || entry.cwd },
		workspaces: context.pool.list(),
		projects: await listProjects(context.config.agentDir),
		state: toSessionState(rawState),
		process: "running",
		hasMore: start > 0,
		oldestOffset: start,
		turnOffset: messages.messages.slice(0, start).filter((message) => message.role === "user").length,
		models: offered.models,
		thinkingLevels: offered.thinkingLevels,
		commands,
		stats,
		messages: messages.messages.slice(start),
		compactions: compactionsFrom(entries),
	};
}

/**
 * The session a read-only paint resumes: the one this directory has a process for, then the
 * one it was painted at last (still on disk), then its newest session, then nothing — which
 * the console shows as empty instead of starting a conversation nobody asked for.
 *
 * The live process wins because a refresh must not silently switch the operator to a
 * different conversation than the one running in front of them.
 */
async function resumeSession(context: BridgeContext, cwd: string): Promise<string | undefined> {
	const live = context.pool.liveIn(cwd);
	if (live !== undefined) return live.sessionFile;
	const remembered = context.pool.lastSessionFor(cwd);
	if (remembered !== undefined && (await hasSessionFile(remembered))) return remembered;
	return latestSession(context.config.agentDir, cwd);
}

/** Paints a session from its file: the whole transcript is on disk, no process needed. */
async function stoppedBootstrap(
	context: BridgeContext,
	cwd: string,
	sessionFile: string,
): Promise<BootstrapPayload> {
	const transcript = await readTranscript(context.config.agentDir, sessionFile);
	const page: MessagePage = transcript === null
		? { messages: [], compactions: [], hasMore: false, oldestOffset: 0, turnOffset: 0 }
		: transcriptPage(transcript, transcript.messages.length, PAGE_SIZE);
	return {
		project: { cwd, name: basename(cwd) || cwd },
		workspaces: context.pool.list(),
		projects: await listProjects(context.config.agentDir),
		state: stateFromTranscript(sessionFile, transcript),
		process: "stopped",
		hasMore: page.hasMore,
		oldestOffset: page.oldestOffset,
		turnOffset: page.turnOffset,
		// No process to ask, so the last one that answered stands in. Switching a model still
		// needs a running session; the command templates are just text and already work.
		...capabilitiesOf(context.config.agentDir),
		stats: statsFromTranscript(sessionFile, transcript),
		messages: page.messages,
		compactions: page.compactions,
	};
}

/** A workspace with no session at all: the console paints its empty state and starts nothing. */
async function emptyBootstrap(context: BridgeContext, cwd: string): Promise<BootstrapPayload> {
	return {
		project: { cwd, name: basename(cwd) || cwd },
		workspaces: context.pool.list(),
		projects: await listProjects(context.config.agentDir),
		state: null,
		process: "stopped",
		...capabilitiesOf(context.config.agentDir),
		stats: statsFromTranscript("", null),
		messages: [],
		compactions: [],
	};
}

/**
 * The state a session file can still describe.
 *
 * The file knows its identity, name, model and thinking level when they were recorded;
 * everything that only a live process knows — streaming, compaction, queued messages —
 * is neutral, because nothing is running.
 */
function stateFromTranscript(sessionFile: string, transcript: SessionTranscript | null): SessionState {
	const model = transcript?.model;
	return {
		sessionId: transcript?.id ?? basename(sessionFile, ".jsonl"),
		sessionFile,
		...(transcript?.name !== undefined ? { sessionName: transcript.name } : {}),
		...(model !== undefined ? { model: toModelChoice(model) } : {}),
		thinkingLevel: transcript?.thinkingLevel ?? "off",
		isStreaming: false,
		isCompacting: false,
		autoCompactionEnabled: true,
		messageCount: transcript?.messages.length ?? 0,
		pendingMessageCount: 0,
	};
}

/** The stats a session file can still describe; what only a process counts stays zero. */
function statsFromTranscript(sessionFile: string, transcript: SessionTranscript | null): SessionStats {
	const counts = transcript?.counts;
	return {
		...(sessionFile.length > 0 ? { sessionFile } : {}),
		sessionId: transcript?.id ?? "",
		userMessages: counts?.user ?? 0,
		assistantMessages: counts?.assistant ?? 0,
		toolCalls: counts?.toolCalls ?? 0,
		toolResults: counts?.toolResults ?? 0,
		totalMessages: transcript?.messages.length ?? 0,
		tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
		cost: 0,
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

/**
 * The runtime switches: each one changes this process only, and none of them is written to
 * `settings.json`. The settings dialog keeps that distinction visible rather than saving
 * them, because the same knob has a file-backed twin that only a restart applies.
 */
async function runtimeSwitch(
	context: BridgeContext,
	request: BridgeRequest,
	message: Record<string, unknown>,
): Promise<{ ok: true }> {
	const entry = await context.pool.open(request.cwd, request.session);
	await entry.pi.send(message);
	return { ok: true };
}

function requireBoolean(value: unknown, name: string): boolean {
	if (typeof value !== "boolean") throw HttpError.badRequest(`${name} must be a boolean`);
	return value;
}

function requireQueueMode(value: unknown, name: string): QueueMode {
	if (value !== "all" && value !== "one-at-a-time") {
		throw HttpError.badRequest(`${name} must be "all" or "one-at-a-time"`);
	}
	return value;
}

export async function setAutoCompaction(context: BridgeContext, request: BridgeRequest): Promise<{ ok: true }> {
	const enabled = requireBoolean(request.body.enabled, "enabled");
	return runtimeSwitch(context, request, { type: "set_auto_compaction", enabled });
}

export async function setAutoRetry(context: BridgeContext, request: BridgeRequest): Promise<{ ok: true }> {
	const enabled = requireBoolean(request.body.enabled, "enabled");
	return runtimeSwitch(context, request, { type: "set_auto_retry", enabled });
}

/** Cancels the retry pi is waiting on; a no-op when it is not retrying. */
export async function abortRetry(context: BridgeContext, request: BridgeRequest): Promise<{ ok: true }> {
	return runtimeSwitch(context, request, { type: "abort_retry" });
}

export async function setSteeringMode(context: BridgeContext, request: BridgeRequest): Promise<{ ok: true }> {
	const mode = requireQueueMode(request.body.mode, "mode");
	return runtimeSwitch(context, request, { type: "set_steering_mode", mode });
}

export async function setFollowUpMode(context: BridgeContext, request: BridgeRequest): Promise<{ ok: true }> {
	const mode = requireQueueMode(request.body.mode, "mode");
	return runtimeSwitch(context, request, { type: "set_follow_up_mode", mode });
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

/** How many trailing turns a fork drops; anything unusable means "none". */
function dropTurnsOf(value: unknown): number {
	const parsed = typeof value === "number" ? value : Number.parseInt(String(value ?? ""), 10);
	return Number.isFinite(parsed) && parsed > 0 ? Math.trunc(parsed) : 0;
}

/** The name a fork leaves behind on the conversation it came from. */
const FORKED_MARK = "(已分叉)";

/**
 * Copies everything before `offset` into a new session and starts a process on it.
 *
 * The original keeps its transcript and its process; it is only renamed, so the sidebar
 * shows which of the two the operator has been working in. The new session starts with
 * the same history, which is what makes re-asking a turn safe: nothing is removed from
 * the conversation that already answered it.
 */
export async function forkSession(
	context: BridgeContext,
	request: BridgeRequest,
): Promise<BootstrapPayload> {
	const path = typeof request.body.path === "string" && request.body.path.length > 0
		? request.body.path
		: request.session;
	if (path === undefined || path.length === 0) throw HttpError.badRequest("path is required");

	const entry = context.pool.get(path);
	const cwd = entry?.cwd ?? request.cwd;
	const forked = await forkSessionFile(context.config.agentDir, path, dropTurnsOf(request.body.dropTurns));
	await markForked(context, path);
	const opened = await context.pool.open(cwd, forked.path);
	context.pool.notify({ type: "sessions_changed", workspace: opened.cwd });
	return bootstrap(context, opened.cwd, opened.sessionFile);
}

/** Renames the conversation a fork came from, whichever way that conversation is reachable. */
async function markForked(context: BridgeContext, path: string): Promise<void> {
	const projects = await listProjects(context.config.agentDir);
	const summary = projects.flatMap((project) => project.sessions).find((session) => session.path === path);
	if (summary === undefined) return;
	const base = summary.name ?? summary.preview ?? "会话";
	if (base.endsWith(FORKED_MARK)) return;
	const name = `${base} ${FORKED_MARK}`;

	const entry = context.pool.get(path);
	if (entry !== undefined) {
		await entry.pi.send({ type: "set_session_name", name });
		return;
	}
	await appendSessionName(context.config.agentDir, path, name);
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

/**
 * Deletes a session file; a process still holding it is stopped first.
 *
 * A session pi has not written to disk yet is only a process. Stopping that process is the
 * whole delete: it must not be reported as "no such session", because the row the operator
 * clicked was real and is now gone.
 */
export async function deleteSession(
	context: BridgeContext,
	request: BridgeRequest,
): Promise<{ projects: ProjectSessions[] }> {
	const path = typeof request.body.path === "string" ? request.body.path : "";
	if (path.length === 0) throw HttpError.badRequest("path is required");

	const entry = context.pool.get(path);
	if (entry !== undefined) await context.pool.close(path);
	const workspace = entry?.cwd ?? request.cwd;

	const exists = await hasSessionFile(path);
	if (!exists) {
		// A leftover row from an older bridge, with neither a process nor a file.
		if (entry === undefined) throw HttpError.notFound("this session has no file yet: it is written by the first message");
	} else {
		await deleteSessionFile(context.config.agentDir, path);
	}
	context.pool.notify({ type: "sessions_changed", workspace });
	return { projects: await listProjects(context.config.agentDir) };
}

/** Opens one session explicitly: this is the only path that may spawn on a click. */
export async function openSession(
	context: BridgeContext,
	request: BridgeRequest,
): Promise<BootstrapPayload> {
	const path = typeof request.body.path === "string" ? request.body.path : request.session;
	if (path === undefined || path.length === 0) throw HttpError.badRequest("path is required");
	const entry = await context.pool.open(request.cwd, path);
	return bootstrap(context, entry.cwd, entry.sessionFile);
}

/** A message offset from a query parameter; anything unusable means "the newest page". */
function offsetOf(value: unknown): number {
	const parsed = typeof value === "number" ? value : Number.parseInt(String(value ?? ""), 10);
	return Number.isFinite(parsed) && parsed > 0 ? Math.trunc(parsed) : 0;
}

/** A page size from a query parameter, clamped so one request cannot ask for everything. */
function pageSizeOf(value: unknown): number {
	const parsed = typeof value === "number" ? value : Number.parseInt(String(value ?? ""), 10);
	if (!Number.isFinite(parsed) || parsed < 1) return PAGE_SIZE;
	return Math.min(Math.trunc(parsed), MAX_PAGE_SIZE);
}

/** `GET /api/messages?before=&limit=`: a page of the painted session, read from its file. */
/** One older page of a conversation; the session file is the source, not the process. */
export async function messagePage(
	context: BridgeContext,
	request: BridgeRequest,
): Promise<MessagePage> {
	const transcript = request.session === undefined
		? null
		: await readTranscript(context.config.agentDir, request.session);
	if (transcript === null) return { messages: [], compactions: [], hasMore: false, oldestOffset: 0, turnOffset: 0 };
	return transcriptPage(transcript, offsetOf(request.body.before), pageSizeOf(request.body.limit));
}

/** Validates the review's `paths` field: workspace-relative file paths. */
function toPaths(value: unknown): string[] {
	if (value === undefined) return [];
	if (!Array.isArray(value)) throw HttpError.badRequest("paths must be an array");
	return value.map((item: unknown) => {
		if (typeof item !== "string" || item.trim().length === 0) {
			throw HttpError.badRequest("a path must be a non-empty string");
		}
		return item;
	});
}

/** The diff of the files a turn touched; `git` says whether they can be put back. */
export async function turnDiff(
	_context: BridgeContext,
	request: BridgeRequest,
): Promise<DiffPayload> {
	return diffFiles(await resolveWorkspacePath(request.cwd), toPaths(request.body.paths));
}

/** Puts the given files back to their committed state. */
export async function revertFiles(
	_context: BridgeContext,
	request: BridgeRequest,
): Promise<{ ok: true }> {
	await restoreFiles(await resolveWorkspacePath(request.cwd), toPaths(request.body.paths));
	return { ok: true };
}
