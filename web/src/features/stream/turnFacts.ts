/**
 * Turn-level facts the transcript reads off a turn: how long it took, whether it exists at
 * all, and which turns stay mounted. Pure — the shell that draws them is `TurnBlock.tsx`.
 */

import type { Turn } from "../../api/types.ts";

const MAX_TURN_NODES = 24;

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

/** Which turns are mounted: the ones around the active turn, not all two hundred. */
export function nodeWindow(turns: Turn[], activeId: string | null): TurnWindow {
	if (turns.length <= MAX_TURN_NODES) return { turns, hiddenBefore: 0, hiddenAfter: 0 };
	const activeIndex = turns.findIndex((turn) => turn.id === activeId);
	const center = activeIndex === -1 ? turns.length - 1 : activeIndex;
	const half = Math.floor(MAX_TURN_NODES / 2);
	const start = Math.max(0, Math.min(turns.length - MAX_TURN_NODES, center - half));
	return {
		turns: turns.slice(start, start + MAX_TURN_NODES),
		hiddenBefore: start,
		hiddenAfter: start + MAX_TURN_NODES < turns.length ? turns.length - start - MAX_TURN_NODES : 0,
	};
}
