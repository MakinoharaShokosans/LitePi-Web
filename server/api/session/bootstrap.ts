/** Painting one session: from its live process, from its file, or as an empty workspace. */
import { basename } from "node:path";
import type {
	BootstrapPayload,
	CommandInfo,
	CompactionRecord,
	MessagePage,
	ModelChoice,
	PiMessage,
	SessionStats,
	ThinkingLevel,
} from "../../../shared/types.ts";
import type { SessionEntry } from "../../runtime/session-pool.ts";
import { resolveWorkspacePath } from "../../workspace/paths.ts";
import { messageOf } from "../../sessions/format.ts";
import {
	latestSession,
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
	// One batch, not two: the console gives up at 130 s, so a second sequential wait could push a
	// slow-but-alive pi past the point where the tab stops listening.
	const [rawState, stats, messages, models, thinkingLevels, entries, commands] = await Promise.all([
		pi.send<RawSessionState>({ type: "get_state" }),
		pi.send<SessionStats>({ type: "get_session_stats" }),
		pi.send<{ messages: PiMessage[] }>({ type: "get_messages" }),
		pi.send<{ models: RawModel[] }>({ type: "get_available_models" }),
		pi.send<{ levels: ThinkingLevel[] }>({ type: "get_available_thinking_levels" }),
		// Older pi builds have no `get_entries`; losing the compaction seams is not a failure.
		pi.send<{ entries: RawSessionEntry[] }>({ type: "get_entries" })
			.then((payload) => payload.entries)
			.catch(() => [] as RawSessionEntry[]),
		// Older pi builds have no `get_commands`; an empty menu is not a failed bootstrap.
		pi.send<{ commands: CommandInfo[] }>({ type: "get_commands" })
			.then((payload) => payload.commands)
			.catch(() => [] as CommandInfo[]),
	]);
	await context.pool.rememberSession(entry.cwd, entry.sessionFile);

	// A long conversation is painted from its newest page of whole turns. The page is cut from the
	// entry log — the history a fold does not shrink — so it starts on a question and numbers
	// itself against every question the session ever asked. `get_messages` supplies only what the
	// log cannot: the answer still arriving, which pi writes when it ends.
	const history = historyOf(entries);
	const source = history.length > 0 ? history : messages.messages;
	const start = pageStart(source, source.length, TURNS_PER_PAGE);
	const tail = source.at(-1)?.timestamp ?? 0;
	const page = [...source.slice(start), ...messages.messages.filter((message) => (message.timestamp ?? 0) > tail)];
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
		turnOffset: source.slice(0, start).filter((message) => message.role === "user").length,
		models: offered.models,
		thinkingLevels: offered.thinkingLevels,
		commands,
		stats,
		messages: page,
		compactions: compactionsOf(entries),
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
		: transcriptPage(transcript, transcript.messages.length, TURNS_PER_PAGE);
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
