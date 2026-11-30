/**
 * Console state: one reducer for session view state, one provider that keeps it
 * in sync with the bridge (bootstrap, SSE events, stats refresh).
 */

import {
	createContext,
	type ReactNode,
	useCallback,
	useContext,
	useEffect,
	useMemo,
	useReducer,
	useRef,
	useState,
} from "react";
import { apiClient, type FileListing, type PromptOptions } from "../api/client.ts";
import type {
	AssistantEvent,
	AuthState,
	BootstrapPayload,
	CommandInfo,
	CompactionRecord,
	DiffPayload,
	ConsoleError,
	ExtensionRequest,
	ExtensionResponse,
	ModelChoice,
	PiEvent,
	PiMessage,
	PreflightReport,
	ProjectInfo,
	ProjectSessions,
	ProviderInput,
	ProviderProbe,
	ProjectConfigSnapshot,
	ProviderSnapshot,
	QueueMode,
	SessionState,
	FsListing,
	SettingScope,
	SettingsSnapshot,
	SkillView,
	SessionStats,
	Theme,
	ThinkingLevel,
	TimelineEntry,
	ToolCallView,
	Turn,
	WorkspaceInfo,
} from "../api/types.ts";
import { consoleError } from "./console-error.ts";
import { createEventBatcher } from "./event-batch.ts";
import { textFromContent, toolEntry, toolOutputText, turnsFromMessages } from "./wire.ts";

export type ThinkingDisplayMode = "collapsed" | "expanded" | "hidden";

/** Local memory of the session each workspace was last painted at. */
const LAST_SESSION_KEY = "litepi:last-session";

/** How long a send may stay unacknowledged before the console calls it undelivered. */
const UNDELIVERED_MS = 3000;

/** #25: a tab that opened without a bridge probes for one, backing off from 5s to 30s. */
const RECONNECT_DELAY_MS = 5000;
const RECONNECT_MAX_DELAY_MS = 30_000;

function readLastSessions(): Record<string, string> {
	try {
		const raw = globalThis.localStorage?.getItem(LAST_SESSION_KEY);
		const parsed: unknown = raw === null || raw === undefined ? null : JSON.parse(raw);
		if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return {};
		const kept: Record<string, string> = {};
		for (const [cwd, path] of Object.entries(parsed as Record<string, unknown>)) {
			if (typeof path === "string") kept[cwd] = path;
		}
		return kept;
	} catch {
		return {};
	}
}

function writeLastSession(cwd: string, path: string): void {
	try {
		const all = readLastSessions();
		if (all[cwd] === path) return;
		globalThis.localStorage?.setItem(LAST_SESSION_KEY, JSON.stringify({ ...all, [cwd]: path }));
	} catch {
		// Private mode and a full quota are not worth failing a paint over.
	}
}

/**
 * The remembered session of `cwd`, only while it still exists: a path nobody lists any
 * more would make pi adopt it as a brand-new empty session.
 */
function lastSessionOf(cwd: string, projects: ProjectSessions[], workspaces: WorkspaceInfo[]): string | null {
	const remembered = readLastSessions()[cwd];
	if (remembered === undefined) return null;
	const listed =
		projects.some((project) => project.sessions.some((session) => session.path === remembered)) ||
		workspaces.some((workspace) => workspace.sessions.some((session) => session.path === remembered));
	return listed ? remembered : null;
}

// ---------------------------------------------------------------------------
// The local queue (#11)
// ---------------------------------------------------------------------------

/** Prompts waiting for a turn to end, kept per session so a refresh or a stopped process keeps them. */
const LOCAL_QUEUE_PREFIX = "litepi:queue:";

function queueKey(sessionFile: string): string {
	return `${LOCAL_QUEUE_PREFIX}${sessionFile}`;
}

function isQueueItem(value: unknown): value is QueueItem {
	if (typeof value !== "object" || value === null) return false;
	const item = value as { id?: unknown; text?: unknown; mode?: unknown; at?: unknown };
	return (
		typeof item.id === "string" &&
		typeof item.text === "string" &&
		(item.mode === "steer" || item.mode === "followUp") &&
		typeof item.at === "number"
	);
}

function readLocalQueue(sessionFile: string | null): QueueItem[] {
	if (sessionFile === null) return [];
	try {
		const raw = globalThis.localStorage?.getItem(queueKey(sessionFile));
		if (raw === null || raw === undefined) return [];
		const parsed: unknown = JSON.parse(raw);
		return Array.isArray(parsed) ? parsed.filter(isQueueItem) : [];
	} catch {
		// Private mode and a hand-edited value are not worth failing a paint over.
		return [];
	}
}

function writeLocalQueue(sessionFile: string | null, items: QueueItem[]): void {
	if (sessionFile === null) return;
	try {
		const key = queueKey(sessionFile);
		if (items.length === 0) globalThis.localStorage?.removeItem(key);
		else globalThis.localStorage?.setItem(key, JSON.stringify(items));
	} catch {
		// Same: without storage the queue still lives in memory.
	}
}

function newQueueItem(text: string, mode: QueueItem["mode"]): QueueItem {
	const id =
		typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
			? crypto.randomUUID()
			: `queue_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
	return { id, text, mode, at: Date.now() };
}

/** What a failure says, for a card that has to name a reason even when there is none. */
function errorMessage(error: unknown, fallback: string): string {
	if (error instanceof Error && error.message.trim().length > 0) return error.message;
	if (typeof error === "string" && error.trim().length > 0) return error;
	return fallback;
}

export type ConnectionStatus = "bridge" | "demo" | "reconnecting";

/** Which read-only panel the right drawer shows; `null` keeps the drawer closed. */
export type InspectorPanel = "session" | "files";

export interface ConsoleState {
	theme: Theme;
	thinkingDisplay: ThinkingDisplayMode;
	sidebarCollapsed: boolean;
	/** The drawer's content; `null` means no drawer, so one click never opens a wrong panel. */
	inspector: InspectorPanel | null;
	/** The settings dialog, open from the top bar or Ctrl+, and closed the same way. */
	settingsOpen: boolean;
	connection: ConnectionStatus;
	/** Every workspace with a running pi process behind it. */
	workspaces: WorkspaceInfo[];
	project: ProjectInfo | null;
	projects: ProjectSessions[];
	session: SessionState | null;
	models: ModelChoice[];
	thinkingLevels: ThinkingLevel[];
	commands: CommandInfo[];
	stats: SessionStats | null;
	turns: Turn[];
	activeTurnId: string | null;
	/**
	 * Turn a slash command was painted into. pi echoes the expanded template as a user
	 * message; without this id the transcript would open a second turn for the same send.
	 */
	pendingEchoTurnId: string | null;
	running: boolean;
	/** Queued prompts as pi holds them, so the composer can name and clear them. */
	queued: { steering: string[]; followUp: string[] };
	/** Per-session run state, so the sidebar can show background work and how it ended. */
	sessions: Record<string, SessionFlag>;
	draft: string;
	extensions: ExtensionRequest[];
	/** When the provider config last changed, so panels can say "已更新,请查看". */
	configChangedAt: number | null;
	/** Whether this bridge asks for a password and this tab has given it. */
	auth: AuthState;
	/**
	 * Whether `auth` came from the bridge yet. Nothing is painted before it does: a console
	 * drawn for a tab that turns out to need a password is a screenful of 401s.
	 */
	authKnown: boolean;
	/** A send that has not been acknowledged by pi yet; never a run state. */
	pending: boolean;
	/** Whether the painted session has a pi process; `stopped` reads its transcript from file. */
	process: "stopped" | "running";
	/** Older turns exist behind the ones painted (see `loadOlder`). */
	hasMore: boolean;
	oldestOffset: number;
	/** User messages the session holds before the painted page, so `#N` is absolute. */
	turnOffset: number;
	loadingOlder: boolean;
	/** The session runs on config older than the files on disk. */
	configStale: boolean;
	/** Prompts waiting for this turn to end; held here, so they survive a stopped process. */
	localQueue: QueueItem[];
	/** Why the painted session stopped, shown as a bar over the transcript. */
	stopFeedback: string | null;
	/** The bridge's last startup check, or null before the first answer. */
	preflight: PreflightReport | null;
	preflightOpen: boolean;
	/** The operator closed the strip; it stays closed until the page reloads. */
	preflightDismissed: boolean;
}

/** One prompt the operator queued while a turn was running. */
export interface QueueItem {
	id: string;
	text: string;
	/** `steer` goes into the running turn at once and cannot be taken back. */
	mode: "steer" | "followUp";
	at: number;
}

/** What the sidebar remembers about a session it is not painting. */
export interface SessionFlag {
	state: "running" | "done" | "error";
	at: number;
	/** Owning workspace, so a workspace that stops running clears its session's dot. */
	cwd: string;
}

type Action =
	| { type: "hydrate"; payload: BootstrapPayload }
	| { type: "set_theme"; theme: Theme }
	| { type: "set_thinking_display"; mode: ThinkingDisplayMode }
	| { type: "set_sidebar_collapsed"; collapsed: boolean }
	| { type: "set_inspector"; panel: InspectorPanel | null }
	| { type: "set_settings_open"; open: boolean }
	| { type: "set_connection"; connection: ConnectionStatus }
	| { type: "set_projects"; projects: ProjectSessions[] }
	| { type: "set_workspaces"; workspaces: WorkspaceInfo[] }
	| { type: "set_session"; payload: BootstrapPayload }
	| { type: "set_draft"; draft: string }
	/** A slash command is shown before pi answers: it may expand into a whole prompt. */
	| { type: "begin_command_turn"; prompt: string }
	/** The bridge refused the command, so the row it painted never happened. */
	| { type: "command_failed" }
	| { type: "set_running"; running: boolean }
	| { type: "set_stats"; stats: SessionStats }
	| { type: "set_model"; model: ModelChoice }
	| { type: "set_thinking"; level: ThinkingLevel }
	| { type: "set_auto_compaction"; enabled: boolean }
	| { type: "set_auto_retry"; enabled: boolean }
	| { type: "set_queue_mode"; steering?: QueueMode; followUp?: QueueMode }
	| { type: "rename_session"; path: string; name: string }
	| { type: "set_queue"; steering: string[]; followUp: string[] }
	| { type: "mark_session_seen"; path: string }
	/** Run state of a session this tab is not painting, taken straight from its events. */
	| { type: "flag_session"; path: string; cwd: string; state: SessionFlag["state"] }
	| { type: "dismiss_extension"; id: string }
	/** The bridge wrote `models.json`/`auth.json`, here or in another tab. */
	| { type: "set_config_changed"; at: number }
	| { type: "set_auth"; auth: AuthState }
	| { type: "set_pending"; pending: boolean }
	| { type: "set_process"; process: "stopped" | "running" }
	| { type: "set_config_stale"; stale: boolean }
	| { type: "set_loading_older" }
	| { type: "set_stop_feedback"; text: string | null }
	| { type: "set_preflight"; report: PreflightReport }
	| { type: "toggle_preflight" }
	| { type: "dismiss_preflight" }
	/** The send never reached pi: idle again, text back in the composer, a card in the turn. */
	| { type: "send_failed"; text: string; reason: string }
	| { type: "queue_add"; item: QueueItem }
	| { type: "queue_remove"; id: string }
	| { type: "queue_update"; id: string; text: string }
	| { type: "queue_clear" }
	| {
			type: "prepend_older";
			messages: PiMessage[];
			compactions: CompactionRecord[];
			hasMore: boolean;
			oldestOffset: number;
			turnOffset: number;
	  }
	| { type: "apply_event"; event: PiEvent }
	/** One frame worth of events, folded in order; the transport queues them. */
	| { type: "apply_events"; events: PiEvent[] };

export const initialState: ConsoleState = {
	theme: "light",
	thinkingDisplay: "collapsed",
	// A phone opens with the rail collapsed: expanded it is a drawer over the transcript.
	sidebarCollapsed: typeof window !== "undefined" && window.innerWidth <= 1099,
	// The transcript and diffs get the width; the monitor is opt-in.
	inspector: null,
	settingsOpen: false,
	connection: "reconnecting",
	workspaces: [],
	project: null,
	projects: [],
	session: null,
	models: [],
	thinkingLevels: [],
	commands: [],
	stats: null,
	turns: [],
	activeTurnId: null,
	pendingEchoTurnId: null,
	running: false,
	queued: { steering: [], followUp: [] },
	sessions: {},
	draft: "",
	extensions: [],
	configChangedAt: null,
	// Until the bridge says otherwise, assume no password: the demo transport has none.
	auth: { required: false, authenticated: true },
	authKnown: false,
	pending: false,
	process: "stopped",
	hasMore: false,
	oldestOffset: 0,
	turnOffset: 0,
	loadingOlder: false,
	configStale: false,
	localQueue: [],
	stopFeedback: null,
	preflight: null,
	preflightOpen: false,
	preflightDismissed: false,
};

// ---------------------------------------------------------------------------
// Turn and entry helpers
// ---------------------------------------------------------------------------

function newTurn(index: number, userPrompt: string): Turn {
	return {
		id: `turn_${index}`,
		index,
		userPrompt,
		entries: [],
		status: "streaming",
		elapsedMs: 0,
		startedAt: Date.now(),
	};
}

/** The next turn's number: absolute, so a page painted mid-conversation still says `#27`. */
function nextTurnIndex(state: ConsoleState): number {
	return (state.turns.at(-1)?.index ?? state.turnOffset) + 1;
}

function withActiveTurn(state: ConsoleState, update: (turn: Turn) => Turn): ConsoleState {
	if (!state.activeTurnId) return state;
	return {
		...state,
		turns: state.turns.map((turn) => (turn.id === state.activeTurnId ? update(turn) : turn)),
	};
}

/** The row a compaction notice belongs to while nothing is streaming. */
const COMPACTION_PENDING_ID = "compaction_pending";

/**
 * Compaction is not tied to a turn: a manual /compact runs while the session is idle, and a
 * threshold check folds the context before the next prompt starts. Either way the seam has
 * to land on the last turn, or on a turn of its own when the session has none yet.
 */
function withCompactionTarget(state: ConsoleState, update: (turn: Turn) => Turn): ConsoleState {
	const targetId = state.activeTurnId ?? state.turns.at(-1)?.id;
	if (targetId === undefined) {
		const turn = update({ ...newTurn(1, ""), status: "done" });
		return { ...state, turns: [turn] };
	}
	return {
		...state,
		turns: state.turns.map((turn) => (turn.id === targetId ? update(turn) : turn)),
	};
}

/** Replaces the "in progress" line, so a finished compaction does not leave it behind. */
function setCompactionNotice(turn: Turn, text: string | null): Turn {
	const entries = turn.entries.filter((entry) => entry.id !== COMPACTION_PENDING_ID);
	if (text === null) return { ...turn, entries };
	return {
		...turn,
		entries: [...entries, { id: COMPACTION_PENDING_ID, kind: "notice", level: "info", text }],
	};
}

/** Records how the painted session's run ended, so the sidebar can keep showing it. */
function withSessionFlag(state: ConsoleState, flag: SessionFlag["state"]): ConsoleState {
	const path = state.session?.sessionFile;
	const cwd = state.project?.cwd;
	if (path === undefined || cwd === undefined) return state;
	return { ...state, sessions: { ...state.sessions, [path]: { state: flag, at: Date.now(), cwd } } };
}

/**
 * Reconciles the sidebar's per-session dots with the processes that actually exist.
 *
 * A session that stopped being busy ended its turn, even if its frames never reached
 * this tab, and a session that is busy right now is running even when another tab
 * started it. Both come from the workspace list, which carries every live session.
 */
function mergeLiveFlags(
	sessions: Record<string, SessionFlag>,
	workspaces: WorkspaceInfo[],
): Record<string, SessionFlag> {
	const busy = new Map<string, string>();
	for (const workspace of workspaces) {
		for (const session of workspace.sessions) {
			if (session.busy) busy.set(session.path, workspace.cwd);
		}
	}

	const next: Record<string, SessionFlag> = {};
	for (const [path, flag] of Object.entries(sessions)) {
		if (flag.state === "running" && !busy.has(path)) next[path] = { ...flag, state: "done" };
		else next[path] = flag;
	}
	for (const [path, cwd] of busy) {
		if (next[path] === undefined) next[path] = { state: "running", at: Date.now(), cwd };
	}
	return next;
}

function lastEntry(turn: Turn): TimelineEntry | undefined {
	return turn.entries.at(-1);
}

/**
 * Closes what a later frame supersedes, mid-turn.
 *
 * A `running` call here has no result coming: pi sends results in order, so a call still
 * running when the next block starts was cut off. A `preparing` call is different — its
 * arguments are still arriving, and the next toolcall delta is what carries them, so
 * cancelling it here would mark every long argument stream cancelled as it grew.
 * `cancelUnfinished` handles the one that never got to run.
 */
function finalizeStreaming(turn: Turn): Turn {
	let changed = false;
	const entries = turn.entries.map((entry) => {
		if (entry.kind === "thinking" && entry.streaming) {
			changed = true;
			return { ...entry, streaming: false };
		}
		if (entry.kind === "tool" && entry.tool.status === "running") {
			changed = true;
		return { ...entry, tool: { ...entry.tool, status: "cancelled" as const } };
		}
		return entry;
	});
	return changed ? { ...turn, entries } : turn;
}

/**
 * Closes the calls a finished turn will never complete, including one whose arguments
 * were still arriving when it stopped.
 */
function cancelUnfinished(turn: Turn): Turn {
	let changed = false;
	const entries = turn.entries.map((entry) => {
		if (entry.kind === "tool" && (entry.tool.status === "running" || entry.tool.status === "preparing")) {
			changed = true;
			return { ...entry, tool: { ...entry.tool, status: "cancelled" as const } };
		}
		return entry;
	});
	return changed ? { ...turn, entries } : turn;
}

function appendThinking(turn: Turn, delta: string): Turn {
	const tail = lastEntry(turn);
	if (tail?.kind === "thinking" && tail.streaming) {
		return {
			...turn,
			entries: [...turn.entries.slice(0, -1), { ...tail, text: tail.text + delta }],
		};
	}
	return {
		...turn,
		entries: [
			...turn.entries,
			{ id: `${turn.id}_thinking_${turn.entries.length}`, kind: "thinking", text: delta, streaming: true },
		],
	};
}

function appendMarkdown(turn: Turn, delta: string): Turn {
	const closed = finalizeStreaming(turn);
	const tail = lastEntry(closed);
	if (tail?.kind === "markdown") {
		return {
			...closed,
			entries: [...closed.entries.slice(0, -1), { ...tail, text: tail.text + delta }],
		};
	}
	return {
		...closed,
		entries: [
			...closed.entries,
			{ id: `${closed.id}_text_${closed.entries.length}`, kind: "markdown", text: delta },
		],
	};
}

function appendNotice(turn: Turn, level: "info" | "warn" | "error", text: string): Turn {
	return {
		...finalizeStreaming(turn),
		entries: [
			...turn.entries,
			{ id: `${turn.id}_notice_${turn.entries.length}`, kind: "notice", level, text },
		],
	};
}

/** A failure the transcript shows as a card: headline, links, raw text, retry. */
/**
 * A send pi never accepted. The headline is the console's, because what failed is the
 * delivery and not the model; the transport's own words stay underneath it.
 */
function sendFailureCard(reason: string): ConsoleError {
	return { ...consoleError(reason), kind: "request", title: "消息未送达", detail: reason, retryable: true };
}

/**
 * Paints a failed send on the turn the prompt belongs to, or on a row of its own when it
 * never opened one: a prompt that vanished would be indistinguishable from one ignored.
 */
function failSend(state: ConsoleState, text: string, reason: string): ConsoleState {
	const card: TimelineEntry = { id: `send_error_${Date.now()}`, kind: "error", error: sendFailureCard(reason) };
	const active = state.turns.find((turn) => turn.id === state.activeTurnId && turn.status === "streaming");
	if (active === undefined) {
		const turn: Turn = { ...newTurn(nextTurnIndex(state), text), status: "error", entries: [card] };
		return {
			...state,
			turns: [...state.turns, turn],
			activeTurnId: turn.id,
			pendingEchoTurnId: null,
			pending: false,
			running: false,
			draft: text,
		};
	}
	const closed = finalizeStreaming(active);
	const failed: Turn = { ...closed, status: "error", entries: [...closed.entries, card] };
	return {
		...state,
		turns: state.turns.map((turn) => (turn.id === active.id ? failed : turn)),
		pendingEchoTurnId: null,
		pending: false,
		running: false,
		// The text goes back to the composer: a prompt that never left is not lost.
		draft: text,
	};
}

function appendError(turn: Turn, raw: string): Turn {
	const closed = finalizeStreaming(turn);
	const error: ConsoleError = consoleError(raw);
	return {
		...closed,
		entries: [{ id: `${closed.id}_error_${closed.entries.length}`, kind: "error", error }, ...closed.entries],
	};
}

function toolPlaceholder(id: string, name: string): ToolCallView {
	return { id, name, summary: "生成调用参数...", argumentsText: "", output: "", status: "preparing" };
}

function upsertTool(turn: Turn, toolId: string, update: (tool: ToolCallView) => ToolCallView): Turn {
	const closed = finalizeStreaming(turn);
	const index = closed.entries.findIndex((entry) => entry.kind === "tool" && entry.tool.id === toolId);
	if (index === -1) {
		const created = update(toolPlaceholder(toolId, "tool"));
		return {
			...closed,
			entries: [
				...closed.entries,
				{ id: `${closed.id}_tool_${toolId}`, kind: "tool", tool: created },
			],
		};
	}
	const entry = closed.entries[index];
	if (entry?.kind !== "tool") return closed;
	const next = [...closed.entries];
	next[index] = { ...entry, tool: update(entry.tool) };
	return { ...closed, entries: next };
}

/**
 * Closes the turn that was running when pi settled. Finished turns are left exactly as
 * they were: rewriting them would relabel old history as "aborted" when one run stops.
 */
function closeAllTurns(turns: Turn[], aborted: boolean): Turn[] {
	return turns.map((turn) => {
		if (turn.status !== "streaming") return turn;
		const closed = cancelUnfinished(finalizeStreaming(turn));
		return {
			...closed,
			status: "done",
			...(aborted ? { aborted: true } : {}),
			elapsedMs: closed.elapsedMs > 0 ? closed.elapsedMs : Date.now() - closed.startedAt,
		};
	});
}

// ---------------------------------------------------------------------------
// Event application
// ---------------------------------------------------------------------------

/** One streaming frame from the model: its text, its thinking, or the tool call it is building. */
function applyDelta(state: ConsoleState, delta: AssistantEvent): ConsoleState {
	switch (delta.type) {
		case "thinking_delta":
			return withActiveTurn(state, (turn) => appendThinking(turn, delta.delta));
		case "thinking_end":
			return withActiveTurn(state, (turn) => finalizeStreaming(turn));
		case "text_delta":
			return withActiveTurn(state, (turn) => appendMarkdown(turn, delta.delta));
		case "toolcall_start":
			return withActiveTurn(state, (turn) =>
				upsertTool(turn, delta.id, (tool) => ({ ...tool, name: delta.toolName, summary: delta.toolName })),
			);
		case "toolcall_delta":
			return withActiveTurn(state, (turn) =>
				upsertTool(turn, lastToolId(turn) ?? "unknown", (tool) => ({
					...tool,
					argumentBytes: (tool.argumentBytes ?? 0) + delta.delta.length,
				})),
			);
		case "error":
			return withActiveTurn(state, (turn) => appendError(turn, "模型调用失败，没有更多信息"));
		default:
			return state;
	}
}

function applyEvent(state: ConsoleState, event: PiEvent): ConsoleState {
	switch (event.type) {
		case "agent_start":
			return {
				...withSessionFlag(state, "running"),
				// pi owns the run state: the send stops being pending here, not when the button was pressed.
				pending: false,
				running: true,
			};

		case "message_start": {
			const message = event.message;
			if (message.role === "user") {
				if (state.pendingEchoTurnId !== null) {
					return { ...state, pendingEchoTurnId: null, running: true };
				}
				const text = textFromContent(message.content);
				const turn = newTurn(nextTurnIndex(state), text);
				return { ...state, turns: [...state.turns, turn], activeTurnId: turn.id, running: true };
			}
			if (message.role === "assistant") {
				if (state.activeTurnId === null) {
					const turn = newTurn(nextTurnIndex(state), "");
					return { ...state, turns: [...state.turns, turn], activeTurnId: turn.id };
				}
				return withActiveTurn(state, (turn) => finalizeStreaming(turn));
			}
			return state;
		}

		case "message_update":
			// The stream is wire input: a pi binary older than this console sends a
			// message_update without the delta, and a missing field must not blank the page.
			return event.assistantMessageEvent === undefined
				? state
				: applyDelta(state, event.assistantMessageEvent);

		case "message_end": {
			const message = event.message;
			if (message.role !== "assistant") return state;
			return withActiveTurn(state, (turn) => {
				const closed = finalizeStreaming(turn);
				const withModel = message.model ? { ...closed, model: message.model } : closed;
				if (message.stopReason === "error" && message.errorMessage) {
					return { ...appendError(withModel, message.errorMessage), status: "error" };
				}
				return withModel;
			});
		}

		case "tool_execution_start":
			return withActiveTurn(state, (turn) =>
				upsertTool(turn, event.toolCallId, () => toolEntry(event.toolCallId, event.toolName, event.args, "running")),
			);

		case "tool_execution_update":
			return withActiveTurn(state, (turn) =>
				upsertTool(turn, event.toolCallId, (tool) => ({
					...tool,
					status: "running",
					output: toolOutputText(event.partialResult) || tool.output,
				})),
			);

		case "tool_execution_end":
			return withActiveTurn(state, (turn) =>
				upsertTool(turn, event.toolCallId, (tool) => ({
					...tool,
					status: event.isError ? "error" : "ok",
					output: toolOutputText(event.result) || tool.output,
					...(event.durationMs !== undefined ? { durationMs: event.durationMs } : {}),
				})),
			);

		case "turn_end":
			return withActiveTurn(state, (turn) => finalizeStreaming(turn));

		case "agent_end": {
			if (!event.willRetry) return state;
			return withActiveTurn(state, (turn) => appendNotice(turn, "warn", "请求失败，正在自动重试..."));
		}

		case "agent_settled": {
			const failed = state.turns.some((turn) => turn.status === "error");
			return {
				...withSessionFlag(state, failed ? "error" : "done"),
				running: false,
				pending: false,
				pendingEchoTurnId: null,
				turns: closeAllTurns(state.turns, event.aborted),
				...(event.aborted ? { queued: { steering: [], followUp: [] } } : {}),
			};
		}

		case "compaction_start":
			return {
				...withCompactionTarget(state, (turn) => setCompactionNotice(turn, "上下文压缩中…")),
				session: state.session ? { ...state.session, isCompacting: true } : state.session,
			};

		case "compaction_end": {
			const next = {
				...state,
				session: state.session ? { ...state.session, isCompacting: false } : state.session,
			};
			if (event.aborted) {
				return withCompactionTarget(next, (turn) => setCompactionNotice(turn, "压缩已中止"));
			}
			if (event.errorMessage) {
				return withCompactionTarget(next, (turn) => appendError(turn, `压缩失败：${event.errorMessage}`));
			}
			const entry: TimelineEntry = {
				id: `compaction_${Date.now()}`,
				kind: "compaction",
				reason: event.reason,
				...(event.result?.tokensBefore !== undefined ? { tokensBefore: event.result.tokensBefore } : {}),
				...((event.result?.estimatedTokensAfter ?? event.result?.tokensAfter) !== undefined
					? { tokensAfter: event.result?.estimatedTokensAfter ?? event.result?.tokensAfter }
					: {}),
				...(event.result?.summary !== undefined ? { summary: event.result.summary } : {}),
			};
			return withCompactionTarget(next, (turn) => {
				const cleared = setCompactionNotice(finalizeStreaming(turn), null);
				return { ...cleared, entries: [...cleared.entries, entry] };
			});
		}

		case "auto_retry_start":
			return withActiveTurn(state, (turn) =>
				appendNotice(turn, "warn", `第 ${event.attempt}/${event.maxAttempts} 次重试 · ${event.errorMessage}`),
			);

		case "auto_retry_end":
			return withActiveTurn(state, (turn) =>
				event.success
					? appendNotice(turn, "info", "重试成功")
					: appendError(turn, event.finalError ?? "重试失败"),
			);

		case "queue_update":
			return {
				...state,
				// A prompt pi reports in its queue has arrived, even when it starts no turn of its own.
				pending: false,
				queued: { steering: [...event.steering], followUp: [...event.followUp] },
			};

		case "session_info_changed":
			return {
				...state,
				session: state.session ? { ...state.session, sessionName: event.name } : state.session,
			};

		case "thinking_level_changed":
			return {
				...state,
				session: state.session ? { ...state.session, thinkingLevel: event.level } : state.session,
			};

		case "extension_ui_request": {
			if (
				event.method !== "select" &&
				event.method !== "confirm" &&
				event.method !== "input" &&
				event.method !== "editor" &&
				event.method !== "notify"
			) {
				return state;
			}
			const request = event as ExtensionRequest;
			return { ...state, extensions: [...state.extensions, request] };
		}

		default:
			return state;
	}
}

function lastToolId(turn: Turn): string | undefined {
	const entry = lastEntry(turn);
	return entry?.kind === "tool" ? entry.tool.id : undefined;
}

// ---------------------------------------------------------------------------
// Reducer
// ---------------------------------------------------------------------------

function hydrate(state: ConsoleState, payload: BootstrapPayload): ConsoleState {
	const sameWorkspace = state.project?.cwd === payload.project.cwd;
	const sessionFile = payload.state?.sessionFile ?? null;
	// A repaint of the session already on screen keeps what the operator queued meanwhile.
	const sameSession = sessionFile !== null && state.session?.sessionFile === sessionFile;
	return {
		...state,
		project: payload.project,
		workspaces: payload.workspaces,
		projects: payload.projects,
		session: payload.state,
		models: payload.models,
		thinkingLevels: payload.thinkingLevels,
		commands: payload.commands,
		// A workspace with no session has no run behind it: the empty state is null, not an invention.
		stats: payload.state === null ? null : payload.stats,
		turns: turnsFromMessages(payload.messages, payload.compactions, payload.turnOffset ?? 0),
		activeTurnId: null,
		pendingEchoTurnId: null,
		running: payload.state?.isStreaming ?? false,
		pending: false,
		process: payload.process ?? "stopped",
		hasMore: payload.hasMore ?? false,
		oldestOffset: payload.oldestOffset ?? 0,
		turnOffset: payload.turnOffset ?? 0,
		loadingOlder: false,
		localQueue: sameSession ? state.localQueue : readLocalQueue(sessionFile),
		// A session that was already busy when this tab arrived — a reload, a second tab, a turn
		// pi ran from the terminal — never sent its `agent_start` here, so its row would have
		// nothing to show once you look away from it. The workspace list carries every live
		// session's run state, so every paint reconciles the flags against it.
		sessions: mergeLiveFlags(state.sessions, payload.workspaces),
		queued: { steering: [], followUp: [] },
		extensions: [],
		// A half-typed message belongs to the workspace it was typed in.
		draft: sameWorkspace ? state.draft : "",
	};
}

export function consoleReducer(state: ConsoleState, action: Action): ConsoleState {
	switch (action.type) {
		case "hydrate": {
			const next = hydrate(state, action.payload);
			const path = next.session?.sessionFile;
			return {
				...next,
				sessions: path === undefined ? next.sessions : Object.fromEntries(
					Object.entries(next.sessions).filter(([candidate]) => candidate !== path),
				),
				connection: apiClient.mode === "bridge" ? "bridge" : "demo",
			};
		}
		case "set_session":
			return hydrate(state, action.payload);
		case "set_theme":
			return { ...state, theme: action.theme };
		case "set_thinking_display":
			return { ...state, thinkingDisplay: action.mode };
		case "set_sidebar_collapsed":
			return { ...state, sidebarCollapsed: action.collapsed };
		case "set_inspector":
			return { ...state, inspector: action.panel };
		case "set_settings_open":
			return { ...state, settingsOpen: action.open };
		case "set_connection":
			return { ...state, connection: action.connection };
		case "set_queue":
			return { ...state, queued: { steering: action.steering, followUp: action.followUp } };
		case "mark_session_seen":
			return { ...state, sessions: Object.fromEntries(Object.entries(state.sessions).filter(([path]) => path !== action.path)) };
		case "flag_session":
			return {
				...state,
				sessions: { ...state.sessions, [action.path]: { state: action.state, at: Date.now(), cwd: action.cwd } },
			};
		case "set_projects":
			return { ...state, projects: action.projects };
		case "set_workspaces":
			return {
				...state,
				workspaces: action.workspaces,
				sessions: mergeLiveFlags(state.sessions, action.workspaces),
			};
		case "begin_command_turn": {
			const turn = newTurn(nextTurnIndex(state), action.prompt);
			return {
				...state,
				turns: [...state.turns, turn],
				activeTurnId: turn.id,
				pendingEchoTurnId: turn.id,
			};
		}
		case "command_failed": {
			const pending = state.pendingEchoTurnId;
			if (pending === null) return state;
			return {
				...state,
				turns: state.turns.filter((turn) => turn.id !== pending),
				activeTurnId: state.activeTurnId === pending ? null : state.activeTurnId,
				pendingEchoTurnId: null,
				running: false,
			};
		}
		case "set_draft":
			return { ...state, draft: action.draft };
		case "set_running":
			return { ...state, running: action.running };
		case "set_stats":
			return { ...state, stats: action.stats };
		case "set_model":
			return { ...state, session: state.session ? { ...state.session, model: action.model } : state.session };
		case "set_thinking":
			return {
				...state,
				session: state.session ? { ...state.session, thinkingLevel: action.level } : state.session,
			};
		case "set_auto_compaction":
			return {
				...state,
				session: state.session ? { ...state.session, autoCompactionEnabled: action.enabled } : state.session,
			};
		case "set_auto_retry":
			return {
				...state,
				session: state.session ? { ...state.session, autoRetryEnabled: action.enabled } : state.session,
			};
		case "set_queue_mode":
			return {
				...state,
				session: state.session
					? {
							...state.session,
							...(action.steering !== undefined ? { steeringMode: action.steering } : {}),
							...(action.followUp !== undefined ? { followUpMode: action.followUp } : {}),
						}
					: state.session,
			};
		case "rename_session":
			return {
				...state,
				session:
					state.session?.sessionFile === action.path ? { ...state.session, sessionName: action.name } : state.session,
				projects: state.projects.map((project) => ({
					...project,
					sessions: project.sessions.map((session) =>
						session.path === action.path ? { ...session, name: action.name } : session,
					),
				})),
			};
		case "dismiss_extension":
			return { ...state, extensions: state.extensions.filter((request) => request.id !== action.id) };
		case "set_config_changed":
			return { ...state, configChangedAt: action.at };
		case "set_auth":
			return { ...state, auth: action.auth, authKnown: true };
		case "set_pending":
			return { ...state, pending: action.pending };
		case "set_process":
			return { ...state, process: action.process };
		case "set_config_stale":
			return { ...state, configStale: action.stale };
		case "set_loading_older":
			return { ...state, loadingOlder: true };
		case "set_stop_feedback":
			return { ...state, stopFeedback: action.text };
		case "set_preflight":
			return { ...state, preflight: action.report };
		case "toggle_preflight":
			return { ...state, preflightOpen: !state.preflightOpen };
		case "dismiss_preflight":
			return { ...state, preflightDismissed: true };
		case "send_failed":
			return failSend(state, action.text, action.reason);
		case "queue_add":
			return { ...state, localQueue: [...state.localQueue, action.item] };
		case "queue_remove":
			return { ...state, localQueue: state.localQueue.filter((item) => item.id !== action.id) };
		case "queue_update":
			return {
				...state,
				localQueue: state.localQueue.map((item) => (item.id === action.id ? { ...item, text: action.text } : item)),
			};
		case "queue_clear":
			return { ...state, localQueue: [] };
		case "prepend_older": {
			// Ids from the older page would collide with the painted ones, so they are rebased.
			// Indices are not: each turn carries the number its own page gave it, which counts
			// from the start of the conversation.
			const older = turnsFromMessages(action.messages, action.compactions, action.turnOffset).map(
				(turn, index) => ({ ...turn, id: `turn_${action.oldestOffset}_${index + 1}` }),
			);
			return {
				...state,
				turns: [...older, ...state.turns],
				hasMore: action.hasMore,
				oldestOffset: action.oldestOffset,
				loadingOlder: false,
			};
		}
		case "apply_event":
			return applyEvent(state, action.event);
		case "apply_events":
			return action.events.reduce(applyEvent, state);
	}
}

// ---------------------------------------------------------------------------
// Provider
// ---------------------------------------------------------------------------

/** Console commands. The provider builds this object once, so its identity never changes. */
export interface ConsoleActions {
	toggleTheme: () => void;
	setThinkingDisplay: (mode: ThinkingDisplayMode) => void;
	setSidebarCollapsed: (collapsed: boolean) => void;
	/**
	 * Opens one panel of the right drawer, switches to it, or closes the drawer with `null`.
	 *
	 * The panel is part of the state rather than of the drawer: two buttons in the top bar
	 * and one in the sidebar all have to say which of them is showing.
	 */
	setInspector: (panel: InspectorPanel | null) => void;
	/** Opens or closes the settings dialog; the same button toggles it. */
	setSettingsOpen: (open: boolean) => void;
	setDraft: (draft: string) => void;
	sendPrompt: (text: string, options?: PromptOptions) => Promise<void>;
	/** Re-sends a prompt as a fresh turn (重新生成 / 重试). */
	resend: (text: string) => Promise<void>;
	abortRun: () => Promise<void>;
	/** Drops every queued steer and follow-up message. */
	clearQueue: () => Promise<void>;
	/** Re-checks the bridge and repaints from it; used by the disconnect banner. */
	reconnect: () => Promise<void>;
	/**
	 * Paints the startup check. Without `refresh` it reuses the report the bridge built while
	 * starting — the one that carries what it changed on disk. `refresh` runs the check again,
	 * which is what the button in the strip does. Errors are swallowed: a bridge that cannot
	 * answer must not break the page it is serving.
	 */
	checkPreflight: (refresh?: boolean) => Promise<void>;
	togglePreflight: () => void;
	dismissPreflight: () => void;
	setModel: (model: ModelChoice) => Promise<void>;
	setThinking: (level: ThinkingLevel) => Promise<void>;
	compact: () => Promise<void>;
	/**
	 * Runtime switches: they change the painted session's process and write no file, so
	 * they apply on the spot and are gone the next time that session's pi starts.
	 */
	setAutoCompaction: (enabled: boolean) => Promise<void>;
	/**
	 * pi answers `get_state` without an auto-retry flag, so this only records what the
	 * console itself set; the dialog shows "未告知" until the operator touches it.
	 */
	setAutoRetry: (enabled: boolean) => Promise<void>;
	/** Cancels the retry pi is waiting on. */
	abortRetry: () => Promise<void>;
	setSteeringMode: (mode: QueueMode) => Promise<void>;
	setFollowUpMode: (mode: QueueMode) => Promise<void>;
	/** Paints an already open workspace; opens it first when it has no pi process yet. */
	activateWorkspace: (cwd: string) => Promise<void>;
	/** Starts a pi process in a new directory and paints it. */
	openWorkspace: (path: string) => Promise<void>;
	/** Stops a workspace's pi process; it stays in the list as a remembered entry. */
	closeWorkspace: (cwd: string) => Promise<void>;
	/** Removes a remembered workspace from the console's list. */
	forgetWorkspace: (cwd: string) => Promise<void>;
	/** The `@` completion list for the active workspace. */
	listFiles: () => Promise<FileListing>;
	/**
	 * Starts a new conversation in `cwd` (default: the painted project) and paints it.
	 *
	 * The pi process starts with the click, so the model and reasoning menus work before
	 * the first message; an empty session already on screen is reused instead of spawning
	 * a second process and a second file.
	 */
	newSession: (cwd?: string) => Promise<void>;
	/** Stops one session's pi process, leaving its conversation on disk. */
	stopSession: (path: string) => Promise<void>;
	switchSession: (cwd: string, path: string) => Promise<void>;
	renameSession: (cwd: string, path: string, name: string) => Promise<void>;
	deleteSession: (cwd: string, path: string) => Promise<void>;
	respondExtension: (response: ExtensionResponse) => Promise<void>;
	/** One `settings.json`, read on demand: the dialog is the only reader. */
	settings: (scope: SettingScope) => Promise<SettingsSnapshot>;
	/**
	 * Saves the changed fields and marks the config stale: pi reads `settings.json` at
	 * startup, so the painted process keeps the old values until it is reloaded.
	 */
	saveSettings: (scope: SettingScope, patch: Record<string, unknown>) => Promise<SettingsSnapshot>;
	projectConfig: () => Promise<ProjectConfigSnapshot>;
	projectFile: (path: string) => Promise<{ path: string; text: string; bytes: number }>;
	/** The skills pi would advertise in the painted workspace. */
	skills: () => Promise<{ skills: SkillView[]; problems: string[] }>;
	skill: (path: string) => Promise<{ path: string; text: string; bytes: number }>;
	/** A directory on the bridge host; the project picker's only data source. */
	browse: (path: string) => Promise<FsListing>;
	providers: () => Promise<ProviderSnapshot>;
	saveProvider: (input: ProviderInput) => Promise<ProviderSnapshot>;
	probeProvider: (provider: string) => Promise<ProviderProbe>;
	removeProvider: (id: string) => Promise<ProviderSnapshot>;
	setProviderKey: (provider: string, key: string | null) => Promise<ProviderSnapshot>;
	/** Removes a stored credential, including an account login. */
	signOutProvider: (provider: string) => Promise<ProviderSnapshot>;
	/** Restarts the workspace's pi process so it re-reads `models.json` and `auth.json`. */
	reloadModels: () => Promise<void>;
	dismissExtension: (id: string) => void;
	refreshStats: () => Promise<void>;
	refreshSessions: () => Promise<ProjectSessions[]>;

	// --- authentication (#2) ---
	login: (password: string) => Promise<void>;
	logout: () => Promise<void>;

	// --- workspace lifecycle (#4, #7, #23) ---
	/** Adds a directory to the sidebar and starts nothing. */
	registerWorkspace: (path: string) => Promise<void>;
	/** Stops the project's processes and deletes every session file under it. */
	deleteProject: (cwd: string) => Promise<void>;
	/** Stops every process in every project. */
	stopAll: () => Promise<void>;

	// --- session lifecycle (#1, #6, #8, #14, #22) ---
	/** Starts a session's pi process explicitly. */
	openSession: (cwd: string, path: string) => Promise<void>;
	/** Loads one older page of the painted session. */
	loadOlder: () => Promise<void>;
	/**
	 * Forks the painted session at a turn (#10): a new session holds everything before it,
	 * the original stays whole and is renamed, and the turn's question goes back to the
	 * composer to be asked differently.
	 */
	forkAt: (turn: Turn) => Promise<void>;

	// --- the local queue (#11) ---
	queueRemove: (id: string) => void;
	queueUpdate: (id: string, text: string) => void;
	queueClear: () => void;
	/** Sends every queued follow-up, in order, once the turn is over. */
	queueFlush: () => Promise<void>;

	// --- turn review (#13) ---
	loadDiff: (paths: string[]) => Promise<DiffPayload>;
	revert: (paths: string[]) => Promise<void>;

	// --- link recovery (#25) ---
	/** Re-probes the bridge; used by the demo banner and the LINK LOST bar. */
	retryBootstrap: () => Promise<void>;
}

export interface ConsoleContextValue extends ConsoleActions {
	state: ConsoleState;
}

export const ConsoleContext = createContext<ConsoleContextValue | null>(null);

export function ConsoleProvider({ children }: { children: ReactNode }) {
	const [state, apply] = useReducer(consoleReducer, initialState);
	const runningRef = useRef(state.running);
	runningRef.current = state.running;
	/** Actions read the latest state through it, which is what keeps their identity stable. */
	const stateRef = useRef(state);
	stateRef.current = state;
	const batcher = useMemo(() => createEventBatcher((events) => apply({ type: "apply_events", events })), [apply]);
	/**
	 * Anything that is not the batch itself lands after the events already queued: a repaint
	 * from the bridge never overtakes a delta in flight, and a session switch never inherits
	 * the tail of the session it replaces.
	 */
	const dispatch = useCallback(
		(action: Action) => {
			if (action.type !== "apply_events") batcher.drain();
			apply(action);
		},
		[batcher],
	);
	const activeCwdRef = useRef<string | null>(null);
	activeCwdRef.current = state.project?.cwd ?? null;
	const activeSessionRef = useRef<string | null>(null);
	activeSessionRef.current = state.session?.sessionFile ?? null;
	/** Bumped by `reconnect` so the event stream is rebuilt against the new transport. */
	const [linkEpoch, setLinkEpoch] = useState(0);
	const connectionRef = useRef(state.connection);
	connectionRef.current = state.connection;
	/** Set while the local queue is being sent, so two settles cannot send the same item twice. */
	const flushingRef = useRef(false);
	/** Set while pi is being restarted for a pending config, for the same reason. */
	const reloadingRef = useRef(false);
	/** The undelivered checks in flight, so nothing outlives the provider. */
	const sendTimers = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());

	useEffect(
		() => () => {
			for (const timer of sendTimers.current) clearTimeout(timer);
			sendTimers.current.clear();
		},
		[],
	);

	useEffect(() => {
		document.documentElement.setAttribute("data-theme", state.theme);
	}, [state.theme]);

	// Every command targets the session on screen; one place keeps the transport in step.
	useEffect(() => {
		const sessionFile = state.session?.sessionFile ?? null;
		apiClient.setSession(sessionFile);
		const cwd = state.project?.cwd;
		if (sessionFile !== null && cwd !== undefined) writeLastSession(cwd, sessionFile);
	}, [state.session?.sessionFile, state.project?.cwd]);

	const refreshStats = useCallback(async () => {
		if (apiClient.mode !== "bridge") return;
		const live = await apiClient.liveState();
		dispatch({ type: "set_stats", stats: live.stats });
	}, [dispatch]);

	const refreshSessions = useCallback(async () => {
		const projects = await apiClient.sessions();
		dispatch({ type: "set_projects", projects });
		return projects;
	}, [dispatch]);

	/**
	 * The startup check: what the bridge found, and what it changed on disk while starting.
	 *
	 * Nothing awaits it, so a slow or silent bridge delays no paint; a report that never
	 * arrives leaves the strip absent rather than the console broken.
	 */
	const checkPreflight = useCallback(async (refresh?: boolean) => {
		try {
			dispatch({ type: "set_preflight", report: await apiClient.preflight(refresh) });
		} catch {
			// The report is machine state, not console state: a failed check is worth no bar.
		}
	}, [dispatch]);

	/** The queue belongs to one session, so it is written back whenever either of them moves. */
	useEffect(() => {
		writeLocalQueue(state.session?.sessionFile ?? null, state.localQueue);
	}, [state.session?.sessionFile, state.localQueue]);

	/**
	 * Sends one prompt to pi, and is the only place that decides what a send became.
	 *
	 * The run state is pi's to report (#9): a send only marks `pending`, the first
	 * `agent_start` turns that into `running`, and a request that fails — or one nobody
	 * answered within three seconds — goes back to idle with the text restored and the
	 * reason in the transcript. Returns whether the bridge accepted it.
	 */
	const deliverPrompt = useCallback(
		async (text: string, options?: PromptOptions): Promise<boolean> => {
			const images = options?.images ?? [];
			const files = options?.files ?? [];
			const trimmed = text.trim();
			if (trimmed.length === 0 && images.length === 0 && files.length === 0) return false;
			dispatch({ type: "set_draft", draft: "" });
			dispatch({ type: "set_pending", pending: true });
			// A command is worth a row of its own: pi answers a template by running its expanded
			// text, so without this the typed `/command` would never appear in the transcript.
			const command = options?.behavior === undefined && trimmed.startsWith("/");
			if (command) dispatch({ type: "begin_command_turn", prompt: trimmed });

			/** The bridge answered: from here only pi's own frames can end the pending state. */
			let accepted = false;
			const timer = setTimeout(() => {
				sendTimers.current.delete(timer);
				if (!stateRef.current.pending) return;
				// An answer without an `agent_start` — a steer, or a prompt pi queued — was still
				// delivered; the silence is what makes a send undelivered.
				if (accepted) dispatch({ type: "set_pending", pending: false });
				else dispatch({ type: "send_failed", text: trimmed, reason: "3 秒内没有收到 pi 的响应" });
			}, UNDELIVERED_MS);
			sendTimers.current.add(timer);

			try {
				await apiClient.prompt(trimmed, {
					...(images.length > 0 ? { images } : {}),
					...(files.length > 0 ? { files } : {}),
					...(options?.behavior !== undefined ? { behavior: options.behavior } : {}),
				});
				accepted = true;
				return true;
			} catch (error) {
				clearTimeout(timer);
				sendTimers.current.delete(timer);
				if (command) dispatch({ type: "command_failed" });
				dispatch({ type: "send_failed", text: trimmed, reason: errorMessage(error, "请求未送达 bridge") });
				return false;
			}
		},
		[dispatch],
	);

	const sendPrompt = useCallback(
		async (text: string, options?: PromptOptions) => {
			const trimmed = text.trim();
			const images = options?.images ?? [];
			const files = options?.files ?? [];
			if (trimmed.length === 0 && images.length === 0 && files.length === 0) return;

			// #25: the demo transport is a layout, not a conversation.
			if (apiClient.mode === "demo") throw new Error("未连接 bridge,演示模式不能发送");

			// #8: a project with no session at all has no file to prompt into; the bridge names
			// one only after pi starts, so the send creates the session it is about to use.
			let busy = runningRef.current;
			if (stateRef.current.session === null) {
				try {
					const payload = await apiClient.newSession();
					apiClient.setSession(payload.state?.sessionFile ?? null);
					dispatch({ type: "set_session", payload });
				} catch (error) {
					// Nothing was sent, so the composer keeps what the operator typed.
					dispatch({ type: "set_pending", pending: false });
					dispatch({ type: "set_running", running: false });
					dispatch({ type: "send_failed", text: trimmed, reason: errorMessage(error, "新会话创建失败") });
					return;
				}
				// The session just created is new, so nothing runs in it yet.
				busy = false;
			}

			// #11: while a turn runs, a prompt either steers into it at once or waits here.
			if (busy && (options?.behavior ?? "followUp") !== "steer") {
				dispatch({ type: "set_draft", draft: "" });
				dispatch({ type: "queue_add", item: newQueueItem(trimmed, "followUp") });
				return;
			}

			await deliverPrompt(trimmed, options);
		},
		[deliverPrompt, dispatch],
	);

	/**
	 * Sends the next queued follow-up, in the order they were typed.
	 *
	 * One item per turn: the send starts a turn of its own, and the settle of that turn
	 * asks for the next one. A second settle for the same turn therefore cannot skip a row,
	 * and an item that fails leaves the rest where they are instead of racing past it.
	 */
	const flushQueue = useCallback(async () => {
		if (flushingRef.current) return;
		const item = stateRef.current.localQueue.find((candidate) => candidate.mode === "followUp");
		if (item === undefined) return;
		flushingRef.current = true;
		try {
			dispatch({ type: "queue_remove", id: item.id });
			await deliverPrompt(item.text, {});
		} finally {
			flushingRef.current = false;
		}
	}, [deliverPrompt, dispatch]);

	/** A reload pi confirmed: the files and the running process agree again (#16). */
	const applyReload = useCallback(
		(payload: BootstrapPayload) => {
			apiClient.setSession(payload.state?.sessionFile ?? null);
			dispatch({ type: "set_session", payload });
			dispatch({ type: "set_workspaces", workspaces: payload.workspaces });
			dispatch({ type: "set_config_stale", stale: false });
		},
		[dispatch],
	);

	/**
	 * #16: a config written while a turn ran is applied when that turn ends. Restarting pi
	 * mid-turn would cut the answer in half, so the settle is the only safe moment.
	 */
	const reloadStaleConfig = useCallback(async () => {
		if (!stateRef.current.configStale || reloadingRef.current) return;
		reloadingRef.current = true;
		try {
			applyReload(await apiClient.reloadModels());
		} catch (error) {
			// Still stale: the marker stays up until pi reads the files.
			dispatch({ type: "set_stop_feedback", text: `配置未能重载 · ${errorMessage(error, "重载失败")}` });
		} finally {
			reloadingRef.current = false;
		}
	}, [applyReload, dispatch]);

	/**
	 * Starts the session a paint landed on, when it is not already running.
	 *
	 * The console shows exactly one conversation, and its model, reasoning and command menus
	 * are calls into that conversation's process: a page that opens onto a stopped session
	 * leaves every control read-only. #1 still holds for the bridge itself — a bridge with no
	 * browser attached starts nothing, and starting a session is a click, not a boot.
	 */
	const startPainted = async (payload: BootstrapPayload): Promise<BootstrapPayload> => {
		const file = payload.state?.sessionFile;
		// The demo transport has no processes to start; only a real bridge can be asked.
		if (payload.process !== "stopped" || file === undefined || apiClient.mode !== "bridge") return payload;
		const cwd = payload.project.cwd;
		apiClient.setWorkspace(cwd);
		apiClient.setSession(file);
		// A failed start leaves the read-only paint in place; startAndPaint reports the reason
		// when the operator asked for this session by name.
		return apiClient.openSession(cwd, file).catch(() => payload);
	};

	/**
	 * The bootstrap call a tab makes for "whatever project it was on".
	 *
	 * The startup check may have pruned the directory this tab remembered — a project that
	 * was deleted while the tab sat open, an unmounted drive, a folder renamed in a shell.
	 * Asking for it again can only answer `404 no such directory`, so the second attempt
	 * forgets the workspace and takes the bridge's own choice: a row that is gone should not
	 * leave a tab stuck on an error, and the sidebar it repaints no longer offers the row.
	 */
	const bootstrapOrAnyProject = useCallback(async (): Promise<BootstrapPayload> => {
		try {
			return await apiClient.bootstrap();
		} catch (error) {
			if (!(error instanceof Error) || !/no such directory/.test(error.message)) throw error;
			apiClient.setWorkspace(null);
			return apiClient.bootstrap();
		}
	}, []);

	/**
	 * Repaints from whatever transport answers now.
	 *
	 * Used after a login, after a project is deleted, and by the demo banner's retry: in
	 * every case the transport may have changed since the last paint.
	 */
	const reloadFromBridge = useCallback(async () => {
		try {
			const auth = await apiClient.auth();
			dispatch({ type: "set_auth", auth });
			if (auth.required && !auth.authenticated) return;
		} catch {
			// A bridge that cannot answer `/api/auth/status` is not a bridge this tab can use.
		}
		const payload = await bootstrapOrAnyProject();
		apiClient.setWorkspace(payload.project.cwd);
		dispatch({ type: "hydrate", payload: await startPainted(payload) });
		// A repaint is the one moment a mounted drive or a pruned project can have changed.
		void checkPreflight();
	}, [bootstrapOrAnyProject, checkPreflight, dispatch]);

	/**
	 * #25: one action behind both banners. Forgetting the transport choice is what lets a tab
	 * that fell back to the demo find the bridge again; the new epoch rebuilds the stream.
	 */
	const retryBootstrap = useCallback(async () => {
		apiClient.reset();
		await reloadFromBridge();
		setLinkEpoch((epoch) => epoch + 1);
	}, [reloadFromBridge]);

	/**
	 * #25: a tab that opened before the bridge existed retries on its own, backing off from
	 * five seconds to thirty, and stops for good the moment a real bridge answers.
	 */
	useEffect(() => {
		if (state.connection !== "demo") return;
		let cancelled = false;
		let delay = RECONNECT_DELAY_MS;
		let timer: ReturnType<typeof setTimeout> | undefined;
		const schedule = (): void => {
			timer = setTimeout(() => {
				void retryBootstrap()
					.catch(() => undefined)
					.then(() => {
						// A bridge that answers stops the polling for good, and says so once. Only a
						// probe that still lands on the demo transport is worth another try.
						if (apiClient.mode === "bridge") {
							dispatch({ type: "set_stop_feedback", text: "已连接 bridge" });
							return;
						}
						if (cancelled) return;
						delay = Math.min(delay * 2, RECONNECT_MAX_DELAY_MS);
						schedule();
					});
			}, delay);
		};
		schedule();
		return () => {
			cancelled = true;
			if (timer !== undefined) clearTimeout(timer);
		};
	}, [state.connection, retryBootstrap, dispatch]);

	useEffect(() => {
		let cancelled = false;
		// The password question comes first: without the cookie, every other call is a 401 and
		// the console would have nothing to paint anyway.
		void apiClient
			.auth()
			.catch(() => ({ required: false, authenticated: true }))
			.then((auth) => {
				if (cancelled) return undefined;
				dispatch({ type: "set_auth", auth });
				if (auth.required && !auth.authenticated) return undefined;
				// No bridge yet is not an error: `bootstrap` falls back to the demo transport,
				// so the console paints something explorable instead of an empty frame.
				return bootstrapOrAnyProject();
			})
			.then(async (payload) => {
				if (cancelled || payload === undefined) return;
				apiClient.setWorkspace(payload.project.cwd);
				const painted = await startPainted(payload);
				if (cancelled) return;
				dispatch({ type: "hydrate", payload: painted });
				// After the payload paints, never before it: the check is the second thing to read.
				void checkPreflight();
			})
			.catch(() => {
				// Even the demo could not paint: show the console's empty state, not a blank page.
				if (!cancelled) dispatch({ type: "set_auth", auth: { required: false, authenticated: true } });
			});
		return () => {
			cancelled = true;
		};
	}, [checkPreflight]);

	useEffect(() => {
		if (state.session === null) return;
		const unsubscribe = apiClient.subscribe((event, workspace, session) => {
			if (event.type === "workspaces_changed") {
				void apiClient.workspaces().then((list) => dispatch({ type: "set_workspaces", workspaces: list }));
				return;
			}
			if (event.type === "sessions_changed") {
				// A session was created, renamed or deleted, here or in another tab: every
				// workspace's list may be stale, and the one on screen may have lost its session.
				void refreshSessions().then(async (projects) => {
					if (event.workspace !== activeCwdRef.current) return;
					const painted = stateRef.current.session?.sessionFile;
					const stillListed = projects.some((project) =>
						project.sessions.some((entry) => entry.path === painted),
					);
					if (painted === undefined || stillListed) return;
					apiClient.setSession(lastSessionOf(activeCwdRef.current ?? "", projects, stateRef.current.workspaces));
					const payload = await apiClient.bootstrap();
					dispatch({ type: "set_session", payload });
				});
				return;
			}
			if (event.type === "extension_ui_request") {
				// pi sends a dialog once. A session this tab is not painting still has to be
				// answerable, so the request carries the session it came from.
				batcher.push(session === undefined ? event : ({ ...event, session } as PiEvent));
				return;
			}
			// The bridge streams every session; only the painted one may mutate this state.
			if (workspace !== undefined && workspace !== activeCwdRef.current) return;
			if (session !== undefined && session !== activeSessionRef.current) {
				// Another session of the same workspace is running: its frames only feed the
				// sidebar's background dot, so a left-behind session keeps reporting progress.
				if (session !== undefined && workspace !== undefined) {
					if (event.type === "agent_start") {
						dispatch({ type: "flag_session", path: session, cwd: workspace, state: "running" });
					} else if (event.type === "agent_settled") {
						dispatch({ type: "flag_session", path: session, cwd: workspace, state: "done" });
					}
				}
				return;
			}
			// The bridge's own bookkeeping frames are not session events.
			if (event.type === "config_changed") {
				dispatch({ type: "set_config_changed", at: Date.now() });
				return;
			}
			// One dispatch per frame: a token stream is faster than the screen.
			batcher.push(event);
			if (event.type === "agent_settled") {
				void refreshStats();
				void refreshSessions();
				// #11, #16: what was waiting for this turn — a queued prompt, a config reload — is due now.
				void flushQueue();
				void reloadStaleConfig();
			} else if (event.type === "session_info_changed") {
				void refreshSessions();
			}
		}, (up) => {
			const wasDown = connectionRef.current === "reconnecting";
			if (up) dispatch({ type: "set_connection", connection: apiClient.mode === "bridge" ? "bridge" : "demo" });
			else if (apiClient.mode === "bridge") dispatch({ type: "set_connection", connection: "reconnecting" });

			if (up && wasDown) {
				// The process behind the stream may have restarted: repaint from it rather than
				// leave the transcript showing a session that no longer exists.
				void apiClient
					.bootstrap()
					.then((payload) => dispatch({ type: "set_session", payload }))
					.catch(() => undefined);
			}
		});
		return unsubscribe;
	}, [batcher, dispatch, flushQueue, refreshSessions, refreshStats, reloadStaleConfig, state.session === null, linkEpoch]);

	/**
	 * Starts one session's process and paints it.
	 *
	 * Choosing a session is asking to use it, so the process starts with the click rather than
	 * with the first message: the model and reasoning menus are calls into that process and
	 * would otherwise be read-only until something was sent. A start that fails still paints
	 * the file on disk, so the console never goes blank on a broken session.
	 */
	/**
	 * Deletes the conversation on screen when nobody has said anything in it.
	 *
	 * A new session starts its process before the first message, so leaving one behind would
	 * fill the rail and the session tree with conversations that never held more than a
	 * model choice. A running turn, a pending send or a compaction is never "empty": those
	 * are what the messages on disk do not show yet. Called before the console paints
	 * something else, so the click that leaves the session also disposes of it.
	 */
	const discardEmptySession = async (): Promise<void> => {
		const current = stateRef.current;
		const session = current.session;
		const cwd = current.project?.cwd;
		const path = session?.sessionFile;
		if (session === null || path === undefined || cwd === undefined) return;
		if (session.messageCount > 0 || current.turns.length > 0) return;
		if (current.running || current.pending || session.isStreaming || session.isCompacting) return;
		// The demo transport has one conversation and no session tree to keep tidy.
		if (apiClient.mode === "demo") return;
		try {
			await apiClient.deleteSession(path);
		} catch {
			// A session the bridge refused to delete stays where it is: an abandoned empty
			// conversation is not worth a bar over the transcript the operator just opened.
		}
	};

	const startAndPaint = async (cwd: string, path: string): Promise<void> => {
		// Reading another conversation is leaving this one; an unsent one does not survive it.
		if (path !== stateRef.current.session?.sessionFile) await discardEmptySession();
		apiClient.setWorkspace(cwd);
		apiClient.setSession(path);
		let payload: BootstrapPayload;
		try {
			payload = await apiClient.openSession(cwd, path);
		} catch (error) {
			dispatch({
				type: "set_stop_feedback",
				text: `启动失败 · ${errorMessage(error, "请求未送达 bridge")} · 先按文件显示`,
			});
			payload = await apiClient.bootstrap();
		}
		dispatch({ type: "set_session", payload });
		// Opening a session clears its background-work badge.
		dispatch({ type: "mark_session_seen", path });
	};

	/**
	 * Starts a new conversation in `cwd` (default: the painted project) and paints it.
	 *
	 * The process starts with the click, not with the first message: the model and reasoning
	 * menus are calls into that process, and a console that unlocks them only after a turn
	 * makes the operator spend a turn to pick a model. An empty session already on screen is
	 * the one the click means, so asking twice does not spawn a second process and file.
	 */
	const newSessionIn = async (cwd?: string): Promise<void> => {
		const current = stateRef.current;
		const target = cwd ?? current.project?.cwd;
		if (target === undefined) {
			dispatch({ type: "set_stop_feedback", text: "新建会话失败 · 先打开一个项目" });
			return;
		}

		if (current.project?.cwd === target && current.session !== null && current.session.messageCount === 0) {
			const file = current.session.sessionFile;
			// Nothing was said in it yet: reuse the session on screen, starting it if a stop took
			// its process away, rather than leaving a second empty conversation behind.
			if (current.process === "running") return;
			if (file !== undefined) {
				await startAndPaint(target, file);
				return;
			}
		}

		apiClient.setWorkspace(target);
		// Leaving an empty conversation for a new one: the click disposes of the old one too.
		await discardEmptySession();
		try {
			const payload = await apiClient.newSession();
			apiClient.setSession(payload.state?.sessionFile ?? null);
			dispatch({ type: "set_session", payload });
		} catch (error) {
			dispatch({
				type: "set_stop_feedback",
				text: `新建会话失败 · ${errorMessage(error, "请求未送达 bridge")}`,
			});
		}
	};

	const actions = useMemo<ConsoleActions>(
		() => ({
			toggleTheme: () => dispatch({ type: "set_theme", theme: stateRef.current.theme === "light" ? "dark" : "light" }),
			setThinkingDisplay: (mode) => dispatch({ type: "set_thinking_display", mode }),
			setSidebarCollapsed: (collapsed) => dispatch({ type: "set_sidebar_collapsed", collapsed }),
			setInspector: (panel) => dispatch({ type: "set_inspector", panel }),
			setSettingsOpen: (open) => dispatch({ type: "set_settings_open", open }),
			setDraft: (draft) => dispatch({ type: "set_draft", draft }),
			sendPrompt,
			resend: (text) => sendPrompt(text, {}),
			clearQueue: async () => {
				await apiClient.clearQueue();
				dispatch({ type: "set_queue", steering: [], followUp: [] });
			},
			reconnect: retryBootstrap,
			checkPreflight,
			togglePreflight: () => dispatch({ type: "toggle_preflight" }),
			dismissPreflight: () => dispatch({ type: "dismiss_preflight" }),
			abortRun: async () => {
				try {
					await apiClient.abort();
				} catch {
					// #9: a bridge that never took the abort cannot have stopped the turn, so
					// the bar stays up instead of the console pretending the run is over.
					dispatch({ type: "set_stop_feedback", text: "中止请求未送达 · 回合可能仍在运行" });
					return;
				}
				dispatch({ type: "set_running", running: false });
			},
			setModel: async (model) => {
				const chosen = await apiClient.setModel(model.provider, model.id);
				dispatch({ type: "set_model", model: chosen });
			},
			setThinking: async (level) => {
				await apiClient.setThinking(level);
				dispatch({ type: "set_thinking", level });
			},
			compact: async () => {
				await apiClient.compact();
				await refreshStats();
			},
			setAutoCompaction: async (enabled) => {
				await apiClient.setAutoCompaction(enabled);
				dispatch({ type: "set_auto_compaction", enabled });
			},
			setAutoRetry: async (enabled) => {
				await apiClient.setAutoRetry(enabled);
				dispatch({ type: "set_auto_retry", enabled });
			},
			abortRetry: async () => {
				await apiClient.abortRetry();
			},
			setSteeringMode: async (mode) => {
				await apiClient.setSteeringMode(mode);
				dispatch({ type: "set_queue_mode", steering: mode });
			},
			setFollowUpMode: async (mode) => {
				await apiClient.setFollowUpMode(mode);
				dispatch({ type: "set_queue_mode", followUp: mode });
			},
			newSession: (cwd) => newSessionIn(cwd),
			activateWorkspace: async (cwd) => {
				if (stateRef.current.project?.cwd === cwd) return;
				await discardEmptySession();
				apiClient.setWorkspace(cwd);
				// Back to the session this workspace was last painted at, when it still exists:
				// a background turn should not be found by opening whatever is newest.
				apiClient.setSession(lastSessionOf(cwd, stateRef.current.projects, stateRef.current.workspaces));
				const payload = await apiClient.bootstrap();
				dispatch({ type: "hydrate", payload: await startPainted(payload) });
			},
			openWorkspace: async (path) => {
				await discardEmptySession();
				const payload = await apiClient.openWorkspace(path);
				apiClient.setWorkspace(payload.project.cwd);
				dispatch({ type: "hydrate", payload });
			},
			closeWorkspace: async (cwd) => {
				const workspaces = await apiClient.closeWorkspace(cwd);
				dispatch({ type: "set_workspaces", workspaces });
			},
			forgetWorkspace: async (cwd) => {
				const workspaces = await apiClient.forgetWorkspace(cwd);
				dispatch({ type: "set_workspaces", workspaces });
			},
			listFiles: () => apiClient.files(),
			stopSession: async (path) => {
				const workspaces = await apiClient.stopSession(path);
				dispatch({ type: "set_workspaces", workspaces });
				// The process we were reading is gone, so its turn will never report back:
				// close what is on screen instead of leaving it "running" forever.
				if (path === stateRef.current.session?.sessionFile) {
					dispatch({ type: "apply_events", events: [{ type: "agent_settled", aborted: true }] });
				}
			},
			/** Selecting a session starts it: another session keeps running in the background. */
			switchSession: (cwd, path) => startAndPaint(cwd, path),
			renameSession: async (cwd, path, name) => {
				apiClient.setWorkspace(cwd);
				const projects = await apiClient.renameSession(path, name);
				dispatch({ type: "set_projects", projects });
				dispatch({ type: "rename_session", path, name });
			},
			deleteSession: async (cwd, path) => {
				apiClient.setWorkspace(cwd);
				const projects = await apiClient.deleteSession(path);
				dispatch({ type: "set_projects", projects });
				if (stateRef.current.session?.sessionFile === path) {
					apiClient.setSession(null);
					const payload = await apiClient.bootstrap();
					// The console lands on whatever session is left: it runs, like any other click.
					dispatch({ type: "set_session", payload: await startPainted(payload) });
				}
			},
			dismissExtension: (id) => dispatch({ type: "dismiss_extension", id }),
			providers: () => apiClient.providers(),
			settings: (scope) => apiClient.settings(scope),
			saveSettings: async (scope, patch) => {
				const snapshot = await apiClient.saveSettings(scope, patch);
				// pi reads the file once, at startup: the marker says "written, not loaded".
				dispatch({ type: "set_config_stale", stale: true });
				return snapshot;
			},
			projectConfig: () => apiClient.projectConfig(),
			projectFile: (path) => apiClient.projectFile(path),
			skills: () => apiClient.skills(),
			skill: (path) => apiClient.skill(path),
			browse: (path) => apiClient.browse(path),
			// #16: the files are written, but the painted session keeps running the old ones.
			saveProvider: async (input) => {
				const snapshot = await apiClient.saveProvider(input);
				dispatch({ type: "set_config_stale", stale: true });
				return snapshot;
			},
			probeProvider: (provider) => apiClient.probeProvider(provider),
			removeProvider: async (id) => {
				const snapshot = await apiClient.removeProvider(id);
				dispatch({ type: "set_config_stale", stale: true });
				return snapshot;
			},
			setProviderKey: async (provider, key) => {
				const snapshot = await apiClient.setProviderKey(provider, key);
				dispatch({ type: "set_config_stale", stale: true });
				return snapshot;
			},
			signOutProvider: async (provider) => {
				const snapshot = await apiClient.signOutProvider(provider);
				dispatch({ type: "set_config_stale", stale: true });
				return snapshot;
			},
			reloadModels: async () => {
				applyReload(await apiClient.reloadModels());
			},
			respondExtension: async (response) => {
				const request = stateRef.current.extensions.find((candidate) => candidate.id === response.id);
				dispatch({ type: "dismiss_extension", id: response.id });
				await apiClient.respondExtension(
					request?.session === undefined ? response : { ...response, session: request.session },
				);
			},
			refreshStats,

			// --- authentication (#2) ---
			login: async (password) => {
				await apiClient.login(password);
				dispatch({ type: "set_auth", auth: { required: true, authenticated: true } });
				await reloadFromBridge();
			},
			logout: async () => {
				await apiClient.logout();
				dispatch({ type: "set_auth", auth: { required: true, authenticated: false } });
			},

			// --- workspace lifecycle (#4, #7, #23) ---
			registerWorkspace: async (path) => {
				const workspaces = await apiClient.registerWorkspace(path);
				dispatch({ type: "set_workspaces", workspaces });
			},
			deleteProject: async (cwd) => {
				const result = await apiClient.deleteWorkspace(cwd);
				dispatch({ type: "set_workspaces", workspaces: result.workspaces });
				dispatch({ type: "set_projects", projects: result.projects });
				if (stateRef.current.project?.cwd === cwd) await reloadFromBridge();
			},
			stopAll: async () => {
				const workspaces = await apiClient.stopAll();
				dispatch({ type: "set_workspaces", workspaces });
				dispatch({ type: "set_process", process: "stopped" });
				dispatch({ type: "set_stop_feedback", text: "全部 pi 进程已停止 · 会话与文件保留" });
			},

			// --- session lifecycle (#1, #6, #8, #14, #22) ---
			openSession: (cwd, path) => startAndPaint(cwd, path),
			forkAt: async (turn) => {
				// Every turn after this one is dropped, counted from the end of the file rather
				// than from the screen: a paged transcript only paints the newest turns.
				const dropTurns = stateRef.current.turns.filter(
					(candidate) => candidate.index > turn.index && candidate.userPrompt.trim().length > 0,
				).length;
				let payload: BootstrapPayload;
				try {
					payload = await apiClient.forkSession(dropTurns);
				} catch (error) {
					// A fork that did not happen must say so: the transcript still belongs to
					// the session the operator was reading.
					dispatch({ type: "set_stop_feedback", text: `分叉失败 · ${errorMessage(error, "请求未送达 bridge")}` });
					return;
				}
				apiClient.setSession(payload.state?.sessionFile ?? null);
				dispatch({ type: "set_session", payload });
				// The question is the reason to fork: it goes back as a draft, not as a send.
				dispatch({ type: "set_draft", draft: turn.userPrompt });
				dispatch({ type: "set_stop_feedback", text: "已分叉到新会话 · 原会话保留并标记为 (已分叉)" });
				await Promise.all([
					apiClient.sessions().then((projects) => dispatch({ type: "set_projects", projects })),
					apiClient.workspaces().then((workspaces) => dispatch({ type: "set_workspaces", workspaces })),
				]);
			},
			loadOlder: async () => {
				const state = stateRef.current;
				const oldest = state.oldestOffset;
				if (!state.hasMore || state.loadingOlder || oldest <= 0) return;
				dispatch({ type: "set_loading_older" });
				const page = await apiClient.messagePage(oldest, 30);
				dispatch({
					type: "prepend_older",
					messages: page.messages,
					compactions: page.compactions,
					hasMore: page.hasMore,
					oldestOffset: page.oldestOffset,
					turnOffset: page.turnOffset,
				});
			},

			// --- the local queue (#11) ---
			queueRemove: (id) => dispatch({ type: "queue_remove", id }),
			queueUpdate: (id, text) => dispatch({ type: "queue_update", id, text }),
			queueClear: () => dispatch({ type: "queue_clear" }),
			queueFlush: async () => {
				const state = stateRef.current;
				// A running turn gets the queue as it ends; asking now must not cut in front of it.
				if (state.running || state.pending) return;
				await flushQueue();
			},

			// --- turn review (#13) ---
			loadDiff: (paths) => apiClient.diff(paths),
			revert: async (paths) => {
				await apiClient.revert(paths);
			},

			// --- link recovery (#25) ---
			retryBootstrap,

			refreshSessions,
		}),
		// Deliberately state-free: every command reads the latest state through `stateRef`, so
		// panels can depend on a command without depending on the whole console state.
		[applyReload, checkPreflight, flushQueue, refreshSessions, refreshStats, retryBootstrap, sendPrompt],
	);
	const value = useMemo<ConsoleContextValue>(() => ({ ...actions, state }), [actions, state]);

	return <ConsoleContext.Provider value={value}>{children}</ConsoleContext.Provider>;
}

export function useConsole(): ConsoleContextValue {
	const context = useContext(ConsoleContext);
	if (!context) throw new Error("useConsole must be used inside ConsoleProvider");
	return context;
}
