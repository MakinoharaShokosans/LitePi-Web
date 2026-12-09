/**
 * A finished turn drawn as its delivery.
 *
 * What a turn is *for* is the answer. The question is already on screen and the road to the
 * answer — thinking, bash, reads — is what a reader scrolls past; a conversation of twenty past
 * turns was twenty roads with the answer buried in the middle of each. A past turn now draws as
 * question, one line about the work, and the answer; the newest turn keeps its work in the open,
 * because that is the one being watched.
 */

import { describe, expect, it } from "vitest";
import type { TimelineEntry, ToolCallView, Turn } from "../../web/src/api/types.ts";
import { toRows } from "../../web/src/features/stream/InferenceStream.tsx";
import { foldDelivery } from "../../web/src/features/stream/turn/rows.ts";
import { foldsDelivery } from "../../web/src/features/stream/turn/turnFacts.ts";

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

const turn = (overrides: Partial<Turn> = {}): Turn => ({
	id: "turn_3",
	index: 3,
	userPrompt: "把这一轮的活干完",
	entries: [],
	status: "done",
	elapsedMs: 0,
	startedAt: 1,
	...overrides,
});

describe("foldDelivery", () => {
	it("folds the work above the answer into one line and leaves the answer on the page", () => {
		const rows = foldDelivery(toRows([thinking("t1"), bash("b1"), thinking("t2"), answer("a1")]));
		expect(rows.map((row) => row.kind)).toEqual(["work", "entry"]);
		const work = rows[0];
		expect(work?.kind === "work" ? work.rows.length : -1).toBe(3);
		expect(work?.kind === "work" ? work.counts : null).toEqual({
			thinking: 2,
			run: 1,
			edit: 0,
			read: 0,
			other: 0,
			failed: 0,
		});
		const last = rows.at(-1);
		expect(last?.kind === "entry" && last.entry.kind === "markdown" ? last.entry.text : null).toBe("答 a1");
	});

	it("counts the steps that failed, because a fold that hid them would read as a clean run", () => {
		const rows = foldDelivery(toRows([tool("x1", "bash", "error"), bash("b1", 2), answer("a1")]));
		const work = rows[0];
		expect(work?.kind === "work" ? work.counts.failed : -1).toBe(2);
	});

	it("keeps the last two rows when the turn has not delivered an answer yet", () => {
		const rows = foldDelivery(toRows([thinking("t1"), bash("b1"), bash("b2")]));
		expect(rows.map((row) => row.kind)).toEqual(["work", "entry", "entry"]);
		expect(rows.slice(1).map((row) => (row.kind === "entry" ? row.entry.id : ""))).toEqual(["b1", "b2"]);
	});

	it("leaves a turn that is only an answer alone", () => {
		const rows = toRows([answer("a1")]);
		expect(foldDelivery(rows)).toEqual(rows);
	});

	it("folds nothing when there is no work to fold", () => {
		expect(foldDelivery([])).toEqual([]);
	});
});

describe("foldsDelivery", () => {
	it("folds every turn but the newest", () => {
		expect(foldsDelivery(turn({ id: "turn_2" }), "turn_3")).toBe(true);
		expect(foldsDelivery(turn({ id: "turn_3" }), "turn_3")).toBe(false);
	});

	it("never folds the turn still being written", () => {
		expect(foldsDelivery(turn({ id: "turn_2", status: "streaming" }), "turn_3")).toBe(false);
	});

	it("never folds a row that only holds a fold marker", () => {
		const seam: Turn = { ...turn({ id: "turn_9", userPrompt: "" }), entries: [
			{ id: "c1", kind: "compaction", reason: "auto", summary: "早先的话" },
		] };
		expect(foldsDelivery(seam, "turn_10")).toBe(false);
	});
});
