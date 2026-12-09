/**
 * The transcript's turn and entry helpers: how a turn opens, what a streaming frame appends,
 * and what a finished or aborted run closes.
 *
 * Each one returns the turn or state it was given, or a copy of it, which is what keeps the
 * reducer a plain switch over pi's events.
 */

import type { ConsoleError, TimelineEntry, ToolCallView, Turn, WorkspaceInfo } from "../../api/types.ts";
import { consoleError } from "./console-error.ts";
import type { ConsoleState, SessionFlag } from "../model/types.ts";

export function newTurn(index: number, userPrompt: string): Turn {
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
export function nextTurnIndex(state: ConsoleState): number {
	return (state.turns.at(-1)?.index ?? state.turnOffset) + 1;
}

export function withActiveTurn(state: ConsoleState, update: (turn: Turn) => Turn): ConsoleState {
	if (!state.activeTurnId) return state;
	return {
		...state,
		turns: state.turns.map((turn) => (turn.id === state.activeTurnId ? update(turn) : turn)),
	};
}

/**
 * Compaction is not tied to a turn: a manual /compact runs while the session is idle, and a
 * threshold check folds the context before the next prompt starts. Either way the seam has
 * to land on the last turn, or on a turn of its own when the session has none yet.
 *
 * That row of its own is a fold marker, not a turn, so it carries no turn number: it sits at
 * the page's offset, which is the position it actually marks. Inventing `#1` for it made the
 * next real turn `#2` — a resumed 25-turn session relabelled itself from the top.
 */
export function withCompactionTarget(state: ConsoleState, update: (turn: Turn) => Turn): ConsoleState {
	const targetId = state.activeTurnId ?? state.turns.at(-1)?.id;
	if (targetId === undefined) {
		const turn = update({ ...newTurn(state.turnOffset, ""), status: "done" });
		return { ...state, turns: [turn] };
	}
	return {
		...state,
		turns: state.turns.map((turn) => (turn.id === targetId ? update(turn) : turn)),
	};
}

/** What a finished fold has to say: the tokens it took, the summary it left. */
type CompactionDone = Partial<Omit<Extract<TimelineEntry, { kind: "compaction" }>, "id" | "kind" | "state">>;

/**
 * The seam a running fold is drawn as: appended where the work stopped, because that is where
 * the fold happened. It is one row, in place — a notice under the turn, or a banner above it,
 * would say "something was folded, somewhere" and leave the reader guessing which work it took.
 */
export function beginCompactionSeam(turn: Turn, reason: string): Turn {
	return {
		...turn,
		entries: [
			...turn.entries,
			{ id: `compaction_live_${Date.now()}`, kind: "compaction", reason, state: "running" },
		],
	};
}

/** The same row, finished: the spinner stops and the summary becomes something to open. */
export function endCompactionSeam(turn: Turn, reason: string, done: CompactionDone): Turn {
	let replaced = false;
	const entries = turn.entries.map((entry) => {
		if (replaced || entry.kind !== "compaction" || entry.state !== "running") return entry;
		replaced = true;
		return { ...entry, ...done, state: "done" as const };
	});
	if (replaced) return { ...turn, entries };
	// A fold that started before this page was painted: there is no row to finish, so it gets one.
	return {
		...turn,
		entries: [
			...entries,
			{ id: `compaction_${Date.now()}`, kind: "compaction", reason, state: "done", ...done },
		],
	};
}

/** Drops a running seam that ended without folding anything. */
export function clearCompactionSeam(turn: Turn): Turn {
	return {
		...turn,
		entries: turn.entries.filter((entry) => entry.kind !== "compaction" || entry.state !== "running"),
	};
}

/** Records how the painted session's run ended, so the sidebar can keep showing it. */
export function withSessionFlag(state: ConsoleState, flag: SessionFlag["state"]): ConsoleState {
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
export function mergeLiveFlags(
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

export function lastToolId(turn: Turn): string | undefined {
	const entry = lastEntry(turn);
	return entry?.kind === "tool" ? entry.tool.id : undefined;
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
export function finalizeStreaming(turn: Turn): Turn {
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

export function appendThinking(turn: Turn, delta: string): Turn {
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

export function appendMarkdown(turn: Turn, delta: string): Turn {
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

export function appendNotice(turn: Turn, level: "info" | "warn" | "error", text: string): Turn {
	return {
		...finalizeStreaming(turn),
		entries: [
			...turn.entries,
			{ id: `${turn.id}_notice_${turn.entries.length}`, kind: "notice", level, text },
		],
	};
}

/** What a failure says, for a card that has to name a reason even when there is none. */
export function errorMessage(error: unknown, fallback: string): string {
	if (error instanceof Error && error.message.trim().length > 0) return error.message;
	if (typeof error === "string" && error.trim().length > 0) return error;
	return fallback;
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
export function failSend(state: ConsoleState, text: string, reason: string): ConsoleState {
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

export function appendError(turn: Turn, raw: string): Turn {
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

export function upsertTool(turn: Turn, toolId: string, update: (tool: ToolCallView) => ToolCallView): Turn {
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
export function closeAllTurns(turns: Turn[], aborted: boolean): Turn[] {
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
