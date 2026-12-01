/**
 * Turn-level facts the transcript reads off a turn: how long it took, whether it exists at
 * all, and which turns stay mounted. Pure — the shell that draws them is `TurnBlock.tsx`.
 */

import type { Turn } from "../../api/types.ts";

export const MAX_TURN_NODES = 24;

/**
 * How many turns stay whole while the rest of the conversation folds above them.
 *
 * The unit of reading a conversation is the turn, so the fold is drawn at that scale: the
 * newest three stay as they were — that is the part being read or watched — and everything
 * behind them becomes one card that says how much it holds and opens on a click.
 */
export const TURN_KEEP = 3;

/** The painted turns split into the part folded behind a card, and the part still drawn. */
export interface TurnFold {
	/** The turns the card stands in for. Empty when the conversation is too short to fold. */
	folded: Turn[];
	/** The turns the list draws, top to bottom. */
	shown: Turn[];
}

/**
 * Folds the conversation behind the newest `keep` turns.
 *
 * Folding one turn saves nothing, so a conversation of `keep + 1` stays whole; from
 * `keep + 2` the older ones move behind the card. `open` unfolds without losing the card:
 * a reader who opened it is auditing, and the way back has to stay where they left it.
 */
export function foldTurns(turns: Turn[], keep = TURN_KEEP, open = false): TurnFold {
	const hidden = turns.length > keep + 1 ? turns.length - keep : 0;
	const folded = turns.slice(0, hidden);
	return { folded, shown: open ? turns : turns.slice(hidden) };
}

/** The number the row that says a turn is starting carries: one past the newest turn. */
export function nextTurnNumber(turns: Turn[]): number {
	return (turns.at(-1)?.index ?? 0) + 1;
}

/**
 * Whether the console is between turns with a run under way — the gap that looks like a stop.
 *
 * The question is asked of `activeTurnId`, not of the turn list's statuses: a run reports
 * `agent_end` between low-level runs and carries on through retries, compaction recovery,
 * steering and queued messages, so a list that happens to hold no streaming turn proves
 * nothing — that test drew a "preparing the next turn" row after every plain answer, after
 * every compaction, and over every session repainted from disk mid-turn. A run with an id to
 * write into is a run with a turn on screen; only a run with nothing to write into is waiting.
 */
export function awaitingNextTurn(input: {
	pending: boolean;
	running: boolean;
	activeTurnId: string | null;
}): boolean {
	return input.pending || (input.running && input.activeTurnId === null);
}

export function formatTurnElapsed(turn: Turn, now: number): string {
	const elapsed = turn.status === "streaming" ? now - turn.startedAt : turn.elapsedMs;
	if (elapsed <= 0) return "";
	return elapsed >= 1000 ? `${(elapsed / 1000).toFixed(1)}s` : `${elapsed}ms`;
}

/**
 * A turn that exists only to hold compaction seams.
 *
 * When every message the console has was written after the last fold, there is no turn to
 * hang the seam on, so the reducer makes one with no prompt. Painting it as `#1 · 完成` with
 * a copy-answer row claims a turn happened where the conversation only recorded that the
 * earlier part was folded away.
 */
export function isSeamOnlyTurn(turn: Turn): boolean {
	return turn.userPrompt.trim() === "" && turn.entries.every((entry) => entry.kind === "compaction");
}

/**
 * Whether a turn draws as its delivery only: question, one line of work, answer.
 *
 * Every turn but the newest one, and never a turn still being written — the newest is the one
 * being read or watched, and a fold it cannot open itself would hide the work in progress. The
 * newest turn is named by id rather than by position, because a page cut in two halves can put
 * a continuation after the turn that owns the question.
 */
export function foldsDelivery(turn: Turn, newestTurnId: string | null): boolean {
	return turn.status !== "streaming" && turn.id !== newestTurnId && !isSeamOnlyTurn(turn);
}

/** Changes whenever the active turn grows, which is when the view should re-pin. */
export function tailStreamSignature(turn: Turn | undefined): string {
	if (!turn) return "";
	const tail = turn.entries.at(-1);
	const size =
		tail === undefined
			? 0
			: tail.kind === "markdown" || tail.kind === "thinking"
				? tail.text.length
				: tail.kind === "tool"
					? tail.tool.output.length + (tail.tool.argumentBytes ?? 0)
					: 0;
	return `${turn.id}:${turn.entries.length}:${size}`;
}

/** One line of a turn, for the rail's tooltip: its answer, or what it did instead. */
export function summarizeTurn(turn: Turn): string {
	const tools = turn.entries.filter((entry) => entry.kind === "tool").length;
	const text = turn.entries.findLast((entry) => entry.kind === "markdown");
	if (text?.kind === "markdown") return text.text.slice(0, 120);
	if (tools > 0) return `${tools} 个工具调用`;
	return turn.userPrompt.slice(0, 120);
}

/** The slice of the turn list that is mounted, and how many turns sit outside it. */
export interface TurnWindow {
	turns: Turn[];
	hiddenBefore: number;
	hiddenAfter: number;
}

/**
 * Which turns are mounted: the ones around the active turn, not all two hundred.
 *
 * A compaction fold marker is dropped first. It is a row in the transcript, not a turn — it
 * has no number to label a node with (invariant 9) — so a node for it would be a jump target
 * that cannot say where it goes, and it would count against the window's budget.
 */
export function nodeWindow(turns: Turn[], activeId: string | null): TurnWindow {
	const nodes = turns.filter((turn) => !isSeamOnlyTurn(turn));
	if (nodes.length <= MAX_TURN_NODES) return { turns: nodes, hiddenBefore: 0, hiddenAfter: 0 };
	const activeIndex = nodes.findIndex((turn) => turn.id === activeId);
	const center = activeIndex === -1 ? nodes.length - 1 : activeIndex;
	const half = Math.floor(MAX_TURN_NODES / 2);
	const start = Math.max(0, Math.min(nodes.length - MAX_TURN_NODES, center - half));
	return {
		turns: nodes.slice(start, start + MAX_TURN_NODES),
		hiddenBefore: start,
		hiddenAfter: start + MAX_TURN_NODES < nodes.length ? nodes.length - start - MAX_TURN_NODES : 0,
	};
}
