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
import { resolveWorkspacePath, type SessionEntry } from "../../session-pool.ts";
import {
	latestSession,
	listProjects,
	pageStart,
	readTranscript,
	transcriptPage,
	TURNS_PER_PAGE,
} from "../../sessions.ts";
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

/** The slice of pi's session entries this bridge reads: only compaction seams matter. */
interface RawSessionEntry {
	type?: string;
	timestamp?: string;
	summary?: string;
	tokensBefore?: number;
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

	// A long conversation is painted from its newest page; older ones come from the file.
	const start = pageStart(messages.messages, messages.messages.length, TURNS_PER_PAGE);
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
		compactions: compactionsFrom(entries, messages.messages),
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

/**
 * pi's compaction entries are the only record of where the context was folded.
 *
 * The seam's position is how many messages came before it, counted off their timestamps: the
 * entries and the messages arrive in two separate answers, and the message list is what the
 * console places the seam against. A message pi did not stamp counts as written before the fold.
 */
function compactionsFrom(entries: RawSessionEntry[], messages: PiMessage[]): CompactionRecord[] {
	return entries.flatMap((entry) => {
		if (entry.type !== "compaction" || entry.summary === undefined) return [];
		const at = entry.timestamp === undefined ? Number.NaN : Date.parse(entry.timestamp);
		if (Number.isNaN(at)) return [];
		return [
			{
				at,
				offset: messages.filter((message) => (message.timestamp ?? 0) <= at).length,
				summary: entry.summary,
				...(entry.tokensBefore !== undefined ? { tokensBefore: entry.tokensBefore } : {}),
			},
		];
	});
}
