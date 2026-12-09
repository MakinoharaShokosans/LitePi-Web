/**
 * Where a compaction seam is drawn, and how many lines it takes.
 *
 * A fold is a position, not a footnote. Drawn from a timestamp it landed wherever the clock
 * happened to agree with a turn's start, and everything the session had ever folded was hoisted
 * above the page as one banner: half a screen of empty paper under an answer that had nothing to
 * do with it, saying "something was folded, somewhere". A seam now carries the message index it
 * sits before, so a fold that interrupted the middle of a turn is drawn in the middle of that
 * turn, between the step before it and the step after. And a turn whose only content is a seam
 * still must not draw `#1 · 完成` with a copy-answer row, claiming a turn where the conversation
 * only recorded a fold.
 */

import { describe, expect, it } from "vitest";
import type { PiMessage, Turn } from "../../web/src/api/types.ts";
import { isSeamOnlyTurn, toRows } from "../../web/src/features/stream/InferenceStream.tsx";
import { foldDelivery } from "../../web/src/features/stream/turn/rows.ts";
import { turnsFromMessages } from "../../web/src/state/transcript/wire.ts";

const t0 = Date.UTC(2025, 10, 30, 10, 0, 0);
const at = (minutes: number) => t0 + minutes * 60_000;

const text = (role: "user" | "assistant", minutes: number, body: string): PiMessage =>
	({ role, timestamp: at(minutes), content: [{ type: "text", text: body }] }) as PiMessage;

/** A fold that happened after `offset` messages, stamped so its id can be named. */
const seam = (offset: number, minutes = offset, summary = `摘要 ${offset}`) => ({ at: at(minutes), offset, summary });

const kinds = (turn: Turn) => turn.entries.map((entry) => entry.kind);

describe("a fold is drawn where it happened", () => {
	it("puts a fold inside the turn whose work it interrupted", () => {
		// One question, three steps of work, a fold, then the answer: the seam belongs between the
		// step before it and the step after, not at the end of the turn.
		const turns = turnsFromMessages(
			[
				text("user", 1, "q1"),
				text("assistant", 2, "step one"),
				text("assistant", 3, "step two"),
				text("assistant", 4, "answer"),
			],
			[seam(2)],
		);
		expect(turns).toHaveLength(1);
		expect(turns[0]?.entries.map((entry) => (entry.kind === "markdown" ? entry.text : entry.kind))).toEqual([
			"step one",
			"compaction",
			"step two",
			"answer",
		]);
	});

	it("puts a fold that came between two turns at the end of the one it ended", () => {
		const turns = turnsFromMessages(
			[text("user", 2, "q1"), text("assistant", 3, "a1"), text("user", 4, "q2"), text("assistant", 5, "a2")],
			[seam(2)],
		);
		expect(turns.map(kinds)).toEqual([["markdown", "compaction"], ["markdown"]]);
	});

	it("draws a fold from before the page as a banner above it, because that is its place", () => {
		// The page starts at message 10 of the file; the fold sat right before its first message.
		const turns = turnsFromMessages(
			[text("user", 20, "q9"), text("assistant", 21, "a9")],
			[seam(10)],
			0,
			10,
		);
		expect(turns.map(kinds)).toEqual([["compaction"], ["markdown"]]);
		// The banner is not a turn: no `#1 · 完成`, no copy-answer row, and the real turn is #1.
		expect(isSeamOnlyTurn(turns[0] as Turn)).toBe(true);
		expect(turns[1]?.index).toBe(1);
		expect(turns[1]?.userPrompt).toBe("q9");
	});

	it("keeps the folds in the order they happened", () => {
		const turns = turnsFromMessages(
			[text("user", 20, "q9"), text("assistant", 21, "a9"), text("assistant", 22, "b9")],
			[seam(2), seam(1)],
		);
		const ids = turns[0]?.entries.filter((entry) => entry.kind === "compaction").map((entry) => entry.id) ?? [];
		expect(ids).toEqual([`compaction_${at(1)}`, `compaction_${at(2)}`]);
	});

	it("makes a seam-only turn when there are folds and no messages at all", () => {
		const turns = turnsFromMessages([], [seam(0), seam(0, 2)]);
		expect(turns).toHaveLength(1);
		expect(kinds(turns[0] as Turn)).toEqual(["compaction", "compaction"]);
		expect(isSeamOnlyTurn(turns[0] as Turn)).toBe(true);
	});

	it("does not call a real turn seam-only", () => {
		const turns = turnsFromMessages([text("user", 20, "q9"), text("assistant", 21, "a9")], []);
		expect(turns).toHaveLength(1);
		expect(isSeamOnlyTurn(turns[0] as Turn)).toBe(false);
	});
});

describe("folding an old turn", () => {
	it("leaves the seam standing, because a fold is not work", () => {
		const tool = (id: string) => ({ id, kind: "tool", tool: { id, name: "bash", argumentsText: "", output: "", status: "ok" } });
		const rows = toRows([
			tool("t1"),
			{ id: "t2", kind: "thinking", text: "想一想" },
			{ id: "c1", kind: "compaction", reason: "threshold", state: "done", summary: "早先的对话" },
			tool("t3"),
			{ id: "t4", kind: "markdown", text: "answer" },
		] as never);
		const folded = foldDelivery(rows);
		// Work, seam, work, answer: the seam keeps its own line instead of disappearing into the
		// row that says "本轮 N 步", and the work on either side of it is folded separately.
		expect(folded.map((row) => row.kind)).toEqual(["work", "seams", "work", "entry"]);
		const answer = folded.at(-1);
		expect(answer?.kind === "entry" && answer.entry.kind === "markdown" && answer.entry.text).toBe("answer");
	});

	it("does not fold a turn of pure prose into a line claiming zero steps", () => {
		const rows = toRows([
			{ id: "t1", kind: "markdown", text: "step one" },
			{ id: "t2", kind: "markdown", text: "step two" },
			{ id: "t3", kind: "markdown", text: "answer" },
		] as never);
		const folded = foldDelivery(rows);
		expect(folded.map((row) => row.kind)).toEqual(["entry", "entry", "entry"]);
	});
});

describe("toRows", () => {
	const entry = (id: string, kind: string) => ({ id, kind }) as never;

	it("folds a run of consecutive seams into one row", () => {
		const rows = toRows([entry("a", "compaction"), entry("b", "compaction"), entry("c", "compaction")]);
		expect(rows).toHaveLength(1);
		expect(rows[0]?.kind).toBe("seams");
	});

	it("counts them, so one line can say ×3", () => {
		const rows = toRows([entry("a", "compaction"), entry("b", "compaction"), entry("c", "compaction")]);
		const row = rows[0];
		expect(row?.kind === "seams" ? row.entries.length : 0).toBe(3);
	});

	it("starts a new run after an answer, because the fold came later", () => {
		const rows = toRows([entry("a", "compaction"), entry("b", "markdown"), entry("c", "compaction")]);
		expect(rows.map((row) => row.kind)).toEqual(["seams", "entry", "seams"]);
	});

	it("keeps a single seam a single seam", () => {
		const rows = toRows([entry("a", "compaction")]);
		expect(rows).toHaveLength(1);
		expect(rows[0]?.kind).toBe("seams");
	});

	it("gives a fold in progress its own row, so the count does not spin", () => {
		const running = { id: "live", kind: "compaction", state: "running" } as never;
		const rows = toRows([entry("a", "compaction"), running]);
		expect(rows.map((row) => row.kind)).toEqual(["seams", "entry"]);
	});
});
