/**
 * Turn entries, translated into the rows the transcript draws.
 *
 * Everything here is pure: a turn's entries come in, the lines that stand for them go out.
 * The grouper collapses a run of reads into one line and a run of folds into one seam; the
 * cluster folds the middle of a long stretch of work. What each row *looks* like is the
 * renderer's business — see `EntryRow.tsx`.
 */

import type { TimelineEntry, ToolCallView } from "../../../api/types.ts";
import { isReadOnlyTool } from "../../../state/transcript/tool-view.ts";

/** One row of the transcript: a folded run of reads, a run of seams, a step cluster, or an entry. */
export type Row =
	| { key: string; kind: "reads"; tools: ToolCallView[] }
	| { key: string; kind: "seams"; entries: Extract<TimelineEntry, { kind: "compaction" }>[] }
	| { key: string; kind: "cluster"; rows: Row[]; counts: StepCounts; hidden: number }
	| { key: string; kind: "work"; rows: Row[]; counts: StepCounts }
	| { key: string; kind: "entry"; entry: TimelineEntry };

/** What a run of work is made of, counted for the one line that stands in for it. */
export interface StepCounts {
	thinking: number;
	run: number;
	edit: number;
	read: number;
	other: number;
	failed: number;
}

/** A compaction entry, narrowed: the seam renderer reads a summary and a token count. */
export type CompactionEntry = Extract<TimelineEntry, { kind: "compaction" }>;

export const MIN_FOLDED_STEPS = 3;


function toolBucket(name: string): "run" | "edit" | "read" | "other" {
	if (name === "bash") return "run";
	if (name === "edit" || name === "write") return "edit";
	if (isReadOnlyTool(name)) return "read";
	return "other";
}

/** Whether a row is *work* — the part of a long turn you watch rather than read. */
function isStep(row: Row): boolean {
	if (row.kind === "reads" || row.kind === "cluster" || row.kind === "work") return true;
	if (row.kind !== "entry") return false;
	return row.entry.kind === "thinking" || row.entry.kind === "tool" || row.entry.kind === "bash";
}

/** Adds one row's steps to the running count. */
function addSteps(counts: StepCounts, row: Row): void {
	if (row.kind === "cluster" || row.kind === "work") {
		for (const key of ["thinking", "run", "edit", "read", "other", "failed"] as const) counts[key] += row.counts[key];
		return;
	}
	if (row.kind === "reads") {
		counts.read += row.tools.length;
		counts.failed += row.tools.filter((tool) => tool.status === "error").length;
		return;
	}
	if (row.kind !== "entry") return;
	const entry = row.entry;
	if (entry.kind === "thinking") {
		counts.thinking += 1;
		return;
	}
	if (entry.kind === "bash") {
		counts.run += 1;
		if (entry.exitCode !== undefined && entry.exitCode !== 0) counts.failed += 1;
		return;
	}
	if (entry.kind === "tool") {
		counts[toolBucket(entry.tool.name)] += 1;
		if (entry.tool.status === "error") counts.failed += 1;
	}
}

function countSteps(rows: Row[]): StepCounts {
	const counts: StepCounts = { thinking: 0, run: 0, edit: 0, read: 0, other: 0, failed: 0 };
	for (const row of rows) addSteps(counts, row);
	return counts;
}

/** How many steps a set of counts adds up to, for the line that stands in for them. */
export function stepTotal(counts: StepCounts): number {
	return counts.thinking + counts.run + counts.edit + counts.read + counts.other;
}

/**
 * Folds a finished turn down to its question, one line about the work, and its delivery.
 *
 * What a turn is *for* is the answer: everything above it is the road, and a conversation of
 * twenty past turns is twenty roads. The question stays (the block already draws it), the last
 * answer stays, and the middle becomes one line that says how much work it took and opens on a
 * click. A turn with no answer yet keeps its last two rows instead of folding to nothing —
 * a turn whose delivery is still being written is not a turn that delivered.
 */
export function foldDelivery(rows: Row[]): Row[] {
	const answer = rows.findLastIndex((row) => row.kind === "entry" && row.entry.kind === "markdown");
	const cut = answer > 0 ? answer : Math.max(rows.length - 2, 0);
	const work = rows.slice(0, cut);
	if (work.length === 0) return rows;
	// A seam is not work. Folding the road must leave the folds standing, or the one line that
	// says where the context was replaced is hidden inside the line that says how much work it
	// took — which is exactly the part of the road a reader is looking for.
	const folded: Row[] = [];
	let run: Row[] = [];
	const flush = (): void => {
		if (run.length === 0) return;
		const counts = countSteps(run);
		// Nothing counted is nothing to count: a turn of pure prose folded to "本轮 0 步" hid two
		// paragraphs behind a line that said it had done nothing. Its rows stay as they are.
		if (stepTotal(counts) === 0) {
			folded.push(...run);
			run = [];
			return;
		}
		if (stepTotal(counts) < MIN_FOLDED_STEPS) {
			folded.push(...expandFoldedRows(run));
			run = [];
			return;
		}
		const first = run[0];
		folded.push({ key: `work_${first?.key ?? folded.length}`, kind: "work", rows: expandFoldedRows(run), counts });
		run = [];
	};
	for (const row of work) {
		if (isLiveStep(row)) {
			flush();
			folded.push(row);
			continue;
		}
		if (row.kind === "seams") {
			flush();
			folded.push(row);
			continue;
		}
		run.push(row);
	}
	flush();
	return [...folded, ...rows.slice(cut)];
}

function expandFoldedRows(rows: Row[]): Row[] {
	return rows.flatMap((row) => (row.kind === "cluster" || row.kind === "work" ? expandFoldedRows(row.rows) : [row]));
}

function isLiveStep(row: Row): boolean {
	if (row.kind === "reads") return row.tools.some((tool) => tool.status === "running" || tool.status === "preparing");
	if (row.kind !== "entry") return false;
	if (row.entry.kind === "thinking") return row.entry.streaming === true;
	return row.entry.kind === "tool" && (row.entry.tool.status === "running" || row.entry.tool.status === "preparing");
}

/**
 * Each contiguous run of completed work becomes one expandable ellipsis. A live call is
 * always a row of its own so the current operation remains visible while the rest quiets.
 */
export function clusterRows(rows: Row[]): Row[] {
	const result: Row[] = [];
	let run: Row[] = [];
	const flush = (): void => {
		if (run.length === 0) return;
		const counts = countSteps(run);
		if (stepTotal(counts) < MIN_FOLDED_STEPS) {
			result.push(...run);
			run = [];
			return;
		}
		result.push({ key: `cluster_${run[0]?.key ?? result.length}`, kind: "cluster", rows: run, counts, hidden: run.length });
		run = [];
	};
	for (const row of rows) {
		if (isStep(row) && !isLiveStep(row)) {
			run.push(row);
			continue;
		}
		flush();
		result.push(row);
	}
	flush();
	return result;
}

/**
 * Groups consecutive read-only calls so ten reads take one line, then folds the middle of
 * a long run of work. Any other entry (text, notice, seam) breaks the run.
 */
export function toRows(entries: TimelineEntry[]): Row[] {
	const rows: Row[] = [];
	let reads: ToolCallView[] = [];
	let seams: CompactionEntry[] = [];

	const flushSeams = () => {
		if (seams.length === 0) return;
		rows.push({ key: `seams_${seams[0]?.id ?? rows.length}`, kind: "seams", entries: seams });
		seams = [];
	};

	const flush = () => {
		if (reads.length === 0) return;
		if (reads.length === 1) {
			const only = reads[0];
			if (only !== undefined) {
				rows.push({ key: `tool_${only.id}`, kind: "entry", entry: { id: only.id, kind: "tool", tool: only } });
			}
		} else {
			const first = reads[0];
			rows.push({ key: `reads_${first?.id ?? rows.length}`, kind: "reads", tools: reads });
		}
		reads = [];
	};

	for (const entry of entries) {
		if (entry.kind === "tool" && isReadOnlyTool(entry.tool.name)) {
			flushSeams();
			reads.push(entry.tool);
			continue;
		}
		if (entry.kind === "compaction") {
			// A fold in progress is its own row: the line that spins says "now", and the finished
			// ones around it are history. Folding them together would draw a spinner over a count.
			if (entry.state === "running") {
				flushSeams();
				flush();
				rows.push({ key: entry.id, kind: "entry", entry });
				continue;
			}
			flush();
			seams.push(entry);
			continue;
		}
		flushSeams();
		flush();
		rows.push({ key: entry.id, kind: "entry", entry });
	}
	flush();
	flushSeams();
	return clusterRows(rows);
}
