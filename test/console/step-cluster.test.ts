/**
 * Folding the middle of a long run of work.
 *
 * A turn that thinks and runs bash for ten minutes paints a screen of cards and three lines
 * of prose. The cards are what you scroll past, so the ones behind the newest five become a
 * single line that says what the work consisted of. Text, errors, notices and seams are
 * never folded: those are the results, and a result is never in the way.
 */

import { describe, expect, it } from "vitest";
import type { TimelineEntry, ToolCallView } from "../../web/src/api/types.ts";
import {
	CLUSTER_KEEP,
	CLUSTER_MIN,
	clusterSummary,
	clusterRows,
	toRows,
} from "../../web/src/features/stream/InferenceStream.tsx";

const thinking = (id: string): TimelineEntry => ({ id, kind: "thinking", text: `想过 ${id}` });
const bash = (id: string, exitCode?: number): TimelineEntry => ({
	id,
	kind: "bash",
	command: `echo ${id}`,
	output: "",
	...(exitCode === undefined ? {} : { exitCode }),
});
const answer = (id: string): TimelineEntry => ({ id, kind: "markdown", text: `答 ${id}` });
const call = (id: string, name: string, status: "ok" | "error" = "ok"): ToolCallView => ({
	id,
	name,
	summary: `${name} ${id}`,
	argumentsText: "{}",
	output: "",
	status,
});

const tool = (id: string, name: string, status: "ok" | "error" = "ok"): TimelineEntry => ({
	id,
	kind: "tool",
	tool: call(id, name, status),
});

const step = (index: number): TimelineEntry => (index % 2 === 0 ? thinking(`t${index}`) : bash(`b${index}`));
const clusterOf = (rows: ReturnType<typeof clusterRows>) => {
	const found = rows.find((row) => row.kind === "cluster");
	if (found === undefined || found.kind !== "cluster") throw new Error("no cluster");
	return found;
};

describe("clusterRows", () => {
	it(`leaves a run of ${CLUSTER_MIN} steps alone, because folding it saves nothing`, () => {
		const rows = clusterRows(toRows(Array.from({ length: CLUSTER_MIN }, (_, index) => step(index))));
		expect(rows.every((row) => row.kind !== "cluster")).toBe(true);
	});

	it("folds a longer run into one row", () => {
		const rows = toRows(Array.from({ length: 12 }, (_, index) => step(index)));
		expect(rows).toHaveLength(1);
		expect(rows[0]?.kind).toBe("cluster");
	});

	it("keeps the newest steps and counts the rest", () => {
		const steps = Array.from({ length: 12 }, (_, index) => step(index));
		const cluster = clusterOf(clusterRows(toRows(steps)));
		expect(cluster.rows).toHaveLength(12);
		expect(cluster.rows.slice(-CLUSTER_KEEP).map((row) => row.key)).toEqual(
			steps.slice(-CLUSTER_KEEP).map((entry) => entry.id),
		);
		expect(cluster.hidden).toBe(12 - CLUSTER_KEEP);
	});

	// Written as numbers, not as `CLUSTER_KEEP`: the suite has to fail when the setting moves.
	it("keeps the newest 5 steps of a run of 12 and folds the other 7", () => {
		const cluster = clusterOf(clusterRows(toRows(Array.from({ length: 12 }, (_, index) => step(index)))));
		expect(cluster.hidden).toBe(7);
		expect(cluster.rows).toHaveLength(12);
	});

	it("counts by verb, not as a total", () => {
		const rows = toRows([...Array.from({ length: 10 }, () => thinking("t")), ...Array.from({ length: 10 }, () => bash("b"))]);
		const cluster = clusterOf(clusterRows(rows));
		// Ten thinking entries share an id in this fixture, which the grouper keys by; the
		// counts are what matter here.
		expect(cluster.counts.thinking).toBe(10);
		expect(cluster.counts.run).toBe(10);
	});

	it("never folds an answer", () => {
		const rows = toRows([...Array.from({ length: 10 }, (_, index) => step(index)), answer("a")]);
		const kinds = rows.map((row) => row.kind);
		expect(kinds).toEqual(["cluster", "entry"]);
		expect(rows[1]?.kind === "entry" ? rows[1].entry.id : "").toBe("a");
	});

	it("never folds an error", () => {
		const rows = toRows([...Array.from({ length: 10 }, (_, index) => step(index)), { id: "e", kind: "error" } as never]);
		expect(rows.map((row) => row.kind)).toEqual(["cluster", "entry"]);
	});

	it("does not stack a cluster on top of the read grouper", () => {
		// Eight consecutive reads are already one line: folding that line saves nothing.
		const rows = toRows(Array.from({ length: 8 }, (_, index) => tool(`r${index}`, "read")));
		expect(rows).toHaveLength(1);
		expect(rows[0]?.kind).toBe("reads");
	});

	it("counts a folded run of reads as the reads it holds", () => {
		// Nine rows: eight steps and the one line that nine reads folded into.
		const rows = toRows([
			...Array.from({ length: 8 }, (_, index) => step(index)),
			...Array.from({ length: 9 }, (_, index) => tool(`r${index}`, "read")),
		]);
		const cluster = clusterOf(rows);
		expect(cluster.rows).toHaveLength(9);
		expect(cluster.counts.read).toBe(9);
		expect(cluster.hidden).toBe(9 - CLUSTER_KEEP);
	});

	it("counts failures without pulling them back into view", () => {
		const rows = toRows([
			...Array.from({ length: 6 }, (_, index) => step(index)),
			tool("x", "bash", "error"),
			bash("y", 2),
		]);
		const cluster = clusterOf(clusterRows(rows));
		expect(cluster.counts.failed).toBe(2);
		expect(cluster.rows).toHaveLength(8);
	});

	it("keeps two runs apart when an answer sits between them", () => {
		const rows = toRows([
			...Array.from({ length: 8 }, (_, index) => step(index)),
			answer("a"),
			...Array.from({ length: 8 }, (_, index) => step(index + 100)),
		]);
		expect(rows.map((row) => row.kind)).toEqual(["cluster", "entry", "cluster"]);
	});
});

describe("clusterSummary", () => {
	it("names only what happened, in verbs", () => {
		expect(clusterSummary({ thinking: 41, run: 18, edit: 9, read: 0, other: 0, failed: 0 })).toBe(
			"思考 41 · 执行 18 · 编辑 9",
		);
	});

	it("says nothing when nothing happened", () => {
		expect(clusterSummary({ thinking: 0, run: 0, edit: 0, read: 0, other: 0, failed: 0 })).toBe("");
	});
});
