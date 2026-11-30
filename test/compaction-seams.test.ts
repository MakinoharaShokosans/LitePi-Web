/**
 * Where a compaction seam is drawn, and how many lines it takes.
 *
 * Two things went wrong in the transcript and this file pins both. A session folded six times
 * painted six separate「以上对话已压缩为摘要」rows, each with its own margins, and because the
 * console only holds the messages written after the last fold, all six landed on the newest
 * turn: half a screen of empty paper that said the same thing six times, under an answer that
 * had nothing to do with it. And a turn whose only content is a seam still drew `#1 · 完成`
 * with a copy-answer row, claiming a turn where the conversation only recorded a fold.
 */

import { describe, expect, it } from "vitest";
import type { PiMessage, Turn } from "../web/src/api/types.ts";
import { isSeamOnlyTurn, toRows } from "../web/src/features/stream/InferenceStream.tsx";
import { turnsFromMessages } from "../web/src/state/wire.ts";

const t0 = Date.UTC(2025, 10, 30, 10, 0, 0);
const at = (minutes: number) => t0 + minutes * 60_000;

const text = (role: "user" | "assistant", minutes: number, body: string): PiMessage =>
	({ role, timestamp: at(minutes), content: [{ type: "text", text: body }] }) as PiMessage;

const seam = (minutes: number, summary = `摘要 ${minutes}`) => ({ at: at(minutes), summary });

const kinds = (turn: Turn) => turn.entries.map((entry) => entry.kind);

describe("withCompactions, through turnsFromMessages", () => {
	it("puts a fold at the end of the turn that was written before it", () => {
		const turns = turnsFromMessages(
			[text("user", 2, "q1"), text("assistant", 3, "a1"), text("user", 4, "q2"), text("assistant", 5, "a2")],
			[seam(4.5)],
		);
		expect(turns.map(kinds)).toEqual([["markdown"], ["markdown", "compaction"]]);
	});

	it("draws folds older than every surviving message as a banner above the conversation", () => {
		const turns = turnsFromMessages(
			[text("user", 20, "q9"), text("assistant", 21, "a9")],
			[seam(1), seam(2), seam(3)],
		);
		expect(turns.map(kinds)).toEqual([
			["compaction", "compaction", "compaction"],
			["markdown"],
		]);
		// The banner is not a turn: no `#1 · 完成`, no copy-answer row, and the real turn is #1.
		expect(isSeamOnlyTurn(turns[0] as Turn)).toBe(true);
		expect(turns[1]?.index).toBe(1);
		expect(turns[1]?.userPrompt).toBe("q9");
	});

	it("keeps the folds in the order they happened", () => {
		const turns = turnsFromMessages([text("user", 20, "q9")], [seam(3), seam(1), seam(2)]);
		const ids = turns[0]?.entries.map((entry) => entry.id) ?? [];
		expect(ids).toEqual([`compaction_${at(1)}`, `compaction_${at(2)}`, `compaction_${at(3)}`]);
	});

	it("makes a seam-only turn when there are folds and no messages at all", () => {
		const turns = turnsFromMessages([], [seam(1), seam(2)]);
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
});
