/** Painting one session: from its live process, from its file, or as an empty workspace. */
import { basename } from "node:path";
import type {
	BootstrapPayload,
	CommandInfo,
	CompactionRecord,
	MessagePage,
	ModelChoice,
	PiMessage,
	ProjectSessions,
	SessionStats,
	ThinkingLevel,
} from "../../../shared/types.ts";
import type { SessionEntry } from "../../runtime/session-pool.ts";
import { resolveWorkspacePath } from "../../workspace/paths.ts";
import { messageOf } from "../../sessions/format.ts";
import {
	listProjects,
	pageStart,
	readTranscript,
	transcriptPage,
	TURNS_PER_PAGE,
} from "../../sessions/index.ts";
import type { BridgeContext } from "../context.ts";
import {
	toModelChoice,
	toSessionState,
	statsFromTranscript,
	stateFromTranscript,
	type RawModel,
	type RawSessionState,
} from "./state.ts";
import { hasSessionFile } from "./transcript.ts";

/**
 * The slice of pi's session entries this bridge reads.
 *
 * The entry log is the conversation's own history, and it is the only complete one: `get_messages`
 * is the *live* list, which after a fold holds just the messages the fold kept. A page cut from
 * that list began in the middle of a turn, and a page numbered against it began at `#1` again.
 */
interface RawSessionEntry {
	type?: string;
	timestamp?: string;
	message?: unknown;
	summary?: string;
	tokensBefore?: number;
	tokensAfter?: number;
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
	let chosen = session ?? context.pool.liveIn(resolvedCwd)?.sessionFile;
	if (chosen === undefined) {
		const remembered = context.pool.lastSessionFor(resolvedCwd);
		if (remembered !== undefined && await hasSessionFile(remembered)) chosen = remembered;
	}
	let projects: ProjectSessions[] | undefined;
	if (chosen === undefined) {
		projects = await listProjects(context.config.agentDir);
		chosen = projects.find((project) => project.cwd === resolvedCwd)?.sessions[0]?.path;
		if (chosen === undefined) return emptyBootstrap(context, resolvedCwd, projects);
	}
	// The resumed session may be the one a process is already working on; if so it is live.
	const resumed = context.pool.get(chosen);
	if (resumed !== undefined) return liveBootstrap(context, resumed, projects);
	await context.pool.rememberSession(resolvedCwd, chosen);
	return stoppedBootstrap(context, resolvedCwd, chosen, projects);
}

/** Paints a session that has a process: its own state is the source of truth. */
async function liveBootstrap(context: BridgeContext, entry: SessionEntry, projects?: ProjectSessions[]): Promise<BootstrapPayload> {
	const { pi } = entry;
	const state = pi.send<RawSessionState>({ type: "get_state" });
	const [rawState, stats, page, models, thinkingLevels, commands] = await Promise.all([
		state,
		pi.send<SessionStats>({ type: "get_session_stats" }),
		state.then((current) => liveTranscriptPage(pi, current.isStreaming || current.isCompacting)),
		pi.send<{ models: RawModel[] }>({ type: "get_available_models" }),
		pi.send<{ levels: ThinkingLevel[] }>({ type: "get_available_thinking_levels" }),
		// Older pi builds have no `get_commands`.
		pi.send<{ commands: CommandInfo[] }>({ type: "get_commands" })
			.then((payload) => payload.commands)
			.catch(() => [] as CommandInfo[]),
	]);
	await context.pool.rememberSession(entry.cwd, entry.sessionFile);

	const offered = {
		models: models.models.map(toModelChoice),
		thinkingLevels: thinkingLevels.levels,
		commands,
	};
	rememberCapabilities(context.config.agentDir, offered);
	return {
		project: { cwd: entry.cwd, name: basename(entry.cwd) || entry.cwd },
		workspaces: context.pool.list(),
		projects: projects ?? await listProjects(context.config.agentDir),
		state: toSessionState(rawState),
		process: "running",
		...page,
		models: offered.models,
		thinkingLevels: offered.thinkingLevels,
		commands,
		stats,
	};
}

/** The live log also covers messages not saved to disk yet. */
async function liveTranscriptPage(pi: SessionEntry["pi"], busy: boolean): Promise<MessagePage> {
	const getMessages = () => pi.send<{ messages: PiMessage[] }>({ type: "get_messages" });
			const [entries, live] = await Promise.all([
			// Older pi builds have no `get_entries`.
			pi.send<{ entries: RawSessionEntry[] }>({ type: "get_entries" })
				.then((payload) => payload.entries)
				.catch(() => [] as RawSessionEntry[]),
				busy ? getMessages() : undefined,
			]);
	const history = historyOf(entries);
	const source = history.length > 0 ? history : (live ?? await getMessages()).messages;
	const start = pageStart(source, source.length, TURNS_PER_PAGE);
	const tail = source.at(-1)?.timestamp ?? 0;
	const page = [...source.slice(start), ...(live?.messages ?? []).filter((message) => (message.timestamp ?? 0) > tail)];
	return {
		hasMore: start > 0,
		oldestOffset: start,
		turnOffset: source.slice(0, start).filter((message) => message.role === "user").length,
		messages: page,
		compactions: compactionsOf(entries),
	};
}

/** Paints a session from its file: the whole transcript is on disk, no process needed. */
async function stoppedBootstrap(
	context: BridgeContext,
	cwd: string,
	sessionFile: string,
	projects?: ProjectSessions[],
): Promise<BootstrapPayload> {
	const transcript = await readTranscript(context.config.agentDir, sessionFile);
	const page: MessagePage = transcript === null
		? { messages: [], compactions: [], hasMore: false, oldestOffset: 0, turnOffset: 0 }
		: transcriptPage(transcript, transcript.messages.length, TURNS_PER_PAGE);
	return {
		project: { cwd, name: basename(cwd) || cwd },
		workspaces: context.pool.list(),
		projects: projects ?? await listProjects(context.config.agentDir),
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
function emptyBootstrap(context: BridgeContext, cwd: string, projects: ProjectSessions[]): BootstrapPayload {
	return {
		project: { cwd, name: basename(cwd) || cwd },
		workspaces: context.pool.list(),
		projects,
		state: null,
		process: "stopped",
		...capabilitiesOf(context.config.agentDir),
		stats: statsFromTranscript("", null),
		messages: [],
		compactions: [],
	};
}

/** The messages in pi's entry log, in the order it wrote them. */
function historyOf(entries: RawSessionEntry[]): PiMessage[] {
	const messages: PiMessage[] = [];
	for (const entry of entries) {
		if (entry.type !== "message") continue;
		const message = messageOf(entry.message);
		if (message !== null) messages.push(message);
	}
	return messages;
}

/**
 * pi's compaction entries are the only record of where the context was folded.
 *
 * A seam's position is how many messages were written before it, and the entry log states that
 * order directly: the fold sits between two entries, so counting the messages walked past is the
 * count. (Counting off timestamps — the messages and the seams used to arrive in two separate
 * answers — put every seam in the same place as soon as a message carried no stamp.)
 */
function compactionsOf(entries: RawSessionEntry[]): CompactionRecord[] {
	const seams: CompactionRecord[] = [];
	let offset = 0;
	for (const entry of entries) {
		if (entry.type === "message") {
			offset += 1;
			continue;
		}
		if (entry.type !== "compaction" || entry.summary === undefined) continue;
		const at = entry.timestamp === undefined ? Number.NaN : Date.parse(entry.timestamp);
		if (Number.isNaN(at)) continue;
		seams.push({
			at,
			offset,
			summary: entry.summary,
			...(entry.tokensBefore !== undefined ? { tokensBefore: entry.tokensBefore } : {}),
			...(entry.tokensAfter !== undefined ? { tokensAfter: entry.tokensAfter } : {}),
		});
	}
	return seams;
}
