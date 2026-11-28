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
	BootstrapPayload,
	CommandInfo,
	ConsoleError,
	ExtensionRequest,
	ExtensionResponse,
	ModelChoice,
	PiEvent,
	ProjectInfo,
	ProjectSessions,
	ProviderInput,
	ProviderProbe,
	ProviderSnapshot,
	SessionState,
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
const LAST_SESSION_KEY = "pi-web:last-session";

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
export type ConnectionStatus = "bridge" | "demo" | "reconnecting";

export interface ConsoleState {
	theme: Theme;
	thinkingDisplay: ThinkingDisplayMode;
	precisionCursor: boolean;
	sidebarCollapsed: boolean;
	inspectorOpen: boolean;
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
	| { type: "toggle_cursor" }
	| { type: "set_sidebar_collapsed"; collapsed: boolean }
	| { type: "set_inspector_open"; open: boolean }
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
	| { type: "rename_session"; path: string; name: string }
	| { type: "set_queue"; steering: string[]; followUp: string[] }
	| { type: "mark_session_seen"; path: string }
	/** Run state of a session this tab is not painting, taken straight from its events. */
	| { type: "flag_session"; path: string; cwd: string; state: SessionFlag["state"] }
	| { type: "dismiss_extension"; id: string }
	| { type: "apply_event"; event: PiEvent }
	/** One frame worth of events, folded in order; the transport queues them. */
	| { type: "apply_events"; events: PiEvent[] };

export const initialState: ConsoleState = {
	theme: "light",
	thinkingDisplay: "collapsed",
	precisionCursor: false,
	// A phone opens with the rail collapsed: expanded it is a drawer over the transcript.
	sidebarCollapsed: typeof window !== "undefined" && window.innerWidth <= 1099,
	// The transcript and diffs get the width; the monitor is opt-in.
	inspectorOpen: false,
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

function applyEvent(state: ConsoleState, event: PiEvent): ConsoleState {
	switch (event.type) {
		case "agent_start":
			return {
				...withSessionFlag(state, "running"),
				running: true,
			};

		case "message_start": {
			const message = event.message;
			if (message.role === "user") {
				if (state.pendingEchoTurnId !== null) {
					return { ...state, pendingEchoTurnId: null, running: true };
				}
				const text = textFromContent(message.content);
				const turn = newTurn(state.turns.length + 1, text);
				return { ...state, turns: [...state.turns, turn], activeTurnId: turn.id, running: true };
			}
			if (message.role === "assistant") {
				if (state.activeTurnId === null) {
					const turn = newTurn(state.turns.length + 1, "");
					return { ...state, turns: [...state.turns, turn], activeTurnId: turn.id };
				}
				return withActiveTurn(state, (turn) => finalizeStreaming(turn));
			}
			return state;
		}

		case "message_update": {
			const delta = event.assistantMessageEvent;
			// The stream is wire input: a pi binary older than this console sends a
			// message_update without the delta, and a missing field must not blank the page.
			if (delta === undefined) return state;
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
	return {
		...state,
		project: payload.project,
		workspaces: payload.workspaces,
		projects: payload.projects,
		session: payload.state,
		models: payload.models,
		thinkingLevels: payload.thinkingLevels,
		commands: payload.commands,
		stats: payload.stats,
		turns: turnsFromMessages(payload.messages, payload.compactions),
		activeTurnId: null,
		pendingEchoTurnId: null,
		running: payload.state.isStreaming,
		queued: { steering: [], followUp: [] },
		extensions: [],
		// A draft belongs to the workspace it was typed in; switching workspaces drops it.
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
		case "toggle_cursor":
			return { ...state, precisionCursor: !state.precisionCursor };
		case "set_sidebar_collapsed":
			return { ...state, sidebarCollapsed: action.collapsed };
		case "set_inspector_open":
			return { ...state, inspectorOpen: action.open };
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
			const turn = newTurn(state.turns.length + 1, action.prompt);
			return {
				...state,
				turns: [...state.turns, turn],
				activeTurnId: turn.id,
				pendingEchoTurnId: turn.id,
				running: true,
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
	togglePrecisionCursor: () => void;
	setSidebarCollapsed: (collapsed: boolean) => void;
	setInspectorOpen: (open: boolean) => void;
	setDraft: (draft: string) => void;
	sendPrompt: (text: string, options?: PromptOptions) => Promise<void>;
	/** Re-sends a prompt as a fresh turn (重新生成 / 重试). */
	resend: (text: string) => Promise<void>;
	abortRun: () => Promise<void>;
	/** Drops every queued steer and follow-up message. */
	clearQueue: () => Promise<void>;
	/** Re-checks the bridge and repaints from it; used by the disconnect banner. */
	reconnect: () => Promise<void>;
	setModel: (model: ModelChoice) => Promise<void>;
	setThinking: (level: ThinkingLevel) => Promise<void>;
	compact: () => Promise<void>;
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
	newSession: () => Promise<void>;
	/** Stops one session's pi process, leaving its conversation on disk. */
	stopSession: (path: string) => Promise<void>;
	switchSession: (cwd: string, path: string) => Promise<void>;
	renameSession: (cwd: string, path: string, name: string) => Promise<void>;
	deleteSession: (cwd: string, path: string) => Promise<void>;
	respondExtension: (response: ExtensionResponse) => Promise<void>;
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

	useEffect(() => {
		let cancelled = false;
		void apiClient.bootstrap().then((payload) => {
			if (cancelled) return;
			apiClient.setWorkspace(payload.project.cwd);
			dispatch({ type: "hydrate", payload });
		});
		return () => {
			cancelled = true;
		};
	}, []);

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
			// One dispatch per frame: a token stream is faster than the screen.
			batcher.push(event);
			if (event.type === "agent_settled") {
				void refreshStats();
				void refreshSessions();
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
	}, [batcher, dispatch, refreshSessions, refreshStats, state.session === null, linkEpoch]);

	const sendPrompt = useCallback(async (text: string, options?: PromptOptions) => {
		const images = options?.images ?? [];
		const files = options?.files ?? [];
		const trimmed = text.trim();
		if (trimmed.length === 0 && images.length === 0 && files.length === 0) return;
		dispatch({ type: "set_draft", draft: "" });
		dispatch({ type: "set_running", running: true });
		const behavior = options?.behavior ?? (runningRef.current ? "steer" : undefined);
		// A command is worth a row of its own: pi answers a template by running its expanded
		// text, so without this the typed `/command` would never appear in the transcript.
		const command = behavior === undefined && trimmed.startsWith("/");
		if (command) dispatch({ type: "begin_command_turn", prompt: trimmed });
		try {
			await apiClient.prompt(trimmed, {
				...(images.length > 0 ? { images } : {}),
				...(files.length > 0 ? { files } : {}),
				...(behavior !== undefined ? { behavior } : {}),
			});
		} catch (error) {
			if (command) dispatch({ type: "command_failed" });
			throw error;
		}
	}, []);

	const reconnect = useCallback(async () => {
		apiClient.reset();
		const payload = await apiClient.bootstrap();
		apiClient.setWorkspace(payload.project.cwd);
		dispatch({ type: "hydrate", payload });
		setLinkEpoch((epoch) => epoch + 1);
	}, []);

	const actions = useMemo<ConsoleActions>(
		() => ({
			toggleTheme: () => dispatch({ type: "set_theme", theme: stateRef.current.theme === "light" ? "dark" : "light" }),
			setThinkingDisplay: (mode) => dispatch({ type: "set_thinking_display", mode }),
			togglePrecisionCursor: () => dispatch({ type: "toggle_cursor" }),
			setSidebarCollapsed: (collapsed) => dispatch({ type: "set_sidebar_collapsed", collapsed }),
			setInspectorOpen: (open) => dispatch({ type: "set_inspector_open", open }),
			setDraft: (draft) => dispatch({ type: "set_draft", draft }),
			sendPrompt,
			resend: (text) => sendPrompt(text, {}),
			clearQueue: async () => {
				await apiClient.clearQueue();
				dispatch({ type: "set_queue", steering: [], followUp: [] });
			},
			reconnect,
			abortRun: async () => {
				await apiClient.abort();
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
			newSession: async () => {
				const payload = await apiClient.newSession();
				apiClient.setSession(payload.state.sessionFile ?? null);
				dispatch({ type: "set_session", payload });
			},
			activateWorkspace: async (cwd) => {
				if (stateRef.current.project?.cwd === cwd) return;
				apiClient.setWorkspace(cwd);
				// Back to the session this workspace was last painted at, when it still exists:
				// a background turn should not be found by opening whatever is newest.
				apiClient.setSession(lastSessionOf(cwd, stateRef.current.projects, stateRef.current.workspaces));
				const payload = await apiClient.bootstrap();
				dispatch({ type: "hydrate", payload });
			},
			openWorkspace: async (path) => {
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
			/** Repaints from another session's own process; nothing is aborted to get there. */
			switchSession: async (cwd, path) => {
				apiClient.setWorkspace(cwd);
				apiClient.setSession(path);
				const payload = await apiClient.bootstrap();
				dispatch({ type: "set_session", payload });
				// Opening a session clears its background-work badge.
				dispatch({ type: "mark_session_seen", path });
			},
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
					dispatch({ type: "set_session", payload });
				}
			},
			dismissExtension: (id) => dispatch({ type: "dismiss_extension", id }),
			providers: () => apiClient.providers(),
			saveProvider: (input) => apiClient.saveProvider(input),
			probeProvider: (provider) => apiClient.probeProvider(provider),
			removeProvider: (id) => apiClient.removeProvider(id),
			setProviderKey: (provider, key) => apiClient.setProviderKey(provider, key),
			signOutProvider: (provider) => apiClient.signOutProvider(provider),
			reloadModels: async () => {
				const payload = await apiClient.reloadModels();
				dispatch({ type: "set_session", payload });
				dispatch({ type: "set_workspaces", workspaces: payload.workspaces });
			},
			respondExtension: async (response) => {
				const request = stateRef.current.extensions.find((candidate) => candidate.id === response.id);
				dispatch({ type: "dismiss_extension", id: response.id });
				await apiClient.respondExtension(
					request?.session === undefined ? response : { ...response, session: request.session },
				);
			},
			refreshStats,
			refreshSessions,
		}),
		// Deliberately state-free: every command reads the latest state through `stateRef`, so
		// panels can depend on a command without depending on the whole console state.
		[refreshSessions, refreshStats, reconnect, sendPrompt],
	);
	const value = useMemo<ConsoleContextValue>(() => ({ ...actions, state }), [actions, state]);

	return <ConsoleContext.Provider value={value}>{children}</ConsoleContext.Provider>;
}

export function useConsole(): ConsoleContextValue {
	const context = useContext(ConsoleContext);
	if (!context) throw new Error("useConsole must be used inside ConsoleProvider");
	return context;
}
