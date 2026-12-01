/**
 * Folding a conversation above its newest turns.
 *
 * The unit of reading a conversation is the turn, so the fold is drawn at that scale: the
 * newest few stay as they were — that is the part being read or watched — and everything
 * behind them becomes one card that says how much it holds. Folding a single turn saves a
 * screen and costs a click, so the fold starts one turn later than "keep + 1". Two facts
 * sit next to the fold because they answer the same question — whether a turn block exists
 * to carry the loader, and what number the one that has not arrived yet will wear.
 */

import { describe, expect, it } from "vitest";
import type { Turn } from "../web/src/api/types.ts";
import { awaitingNextTurn, foldTurns, nextTurnNumber, TURN_KEEP } from "../web/src/features/stream/turnFacts.ts";

const turn = (index: number): Turn => ({
	id: `t${index}`,
	index,
	userPrompt: `问 ${index}`,
	entries: [],
	status: "done",
	startedAt: 0,
	elapsedMs: 1,
});

/** A conversation of `count` turns, numbered the way the reducer numbers them: from 1. */
const conversation = (count: number): Turn[] => Array.from({ length: count }, (_, index) => turn(index + 1));

const ids = (turns: Turn[]): string[] => turns.map((item) => item.id);

describe("foldTurns", () => {
	it(`leaves a conversation of ${TURN_KEEP} + 1 turns whole, because folding one turn saves nothing`, () => {
		const turns = conversation(TURN_KEEP + 1);
		const { folded, shown } = foldTurns(turns);
		expect(folded).toEqual([]);
		expect(shown).toHaveLength(TURN_KEEP + 1);
		expect(shown).toEqual(turns);
	});

	it(`folds everything behind the newest ${TURN_KEEP} turns from ${TURN_KEEP} + 2`, () => {
		const turns = conversation(TURN_KEEP + 2);
		const { folded, shown } = foldTurns(turns);
		expect(shown).toEqual(turns.slice(-TURN_KEEP));
		expect(folded).toEqual(turns.slice(0, turns.length - TURN_KEEP));
	});

	// The number is the product decision, so one case writes it as a number. Every other case
	// is expressed with `TURN_KEEP`, which proves the rule agrees with the constant and says
	// nothing about it: 3 → 4 would leave this suite green.
	it("keeps the newest 3 turns of a 7-turn conversation and folds the other 4", () => {
		const { folded, shown } = foldTurns(conversation(7));
		expect(shown).toHaveLength(3);
		expect(folded).toHaveLength(4);
		expect(shown[0]?.index).toBe(5);
	});

	it("splits the conversation in one place, with no turn in both halves", () => {
		const turns = conversation(12);
		const { folded, shown } = foldTurns(turns);
		// The card sits where the folded turns were: its last turn is the one just before the
		// first drawn turn.
		expect(shown[0]?.index).toBe((folded.at(-1)?.index ?? 0) + 1);
		expect(new Set(ids([...folded, ...shown])).size).toBe(turns.length);
		expect([...folded, ...shown]).toEqual(turns);
	});

	it("unfolds to everything while the card still says what it stands in for", () => {
		const turns = conversation(9);
		const closed = foldTurns(turns);
		const open = foldTurns(turns, TURN_KEEP, true);
		expect(open.shown).toEqual(turns);
		// The way back has to stay where the reader left it, so the card keeps its claim.
		expect(open.folded).toEqual(closed.folded);
		expect(open.folded).toHaveLength(turns.length - TURN_KEEP);
	});

	it.each([1, 10])("counts the kept turns back from the end with keep = %i", (keep) => {
		expect(foldTurns(conversation(keep + 1), keep).folded).toEqual([]);
		const { folded, shown } = foldTurns(conversation(keep + 2), keep);
		expect(shown).toEqual(conversation(keep + 2).slice(-keep));
		expect(folded).toEqual(conversation(keep + 2).slice(0, 2));
	});

	it("never folds an empty conversation", () => {
		expect(foldTurns([])).toEqual({ folded: [], shown: [] });
	});

	it("never folds a single turn", () => {
		const only = turn(1);
		expect(foldTurns([only])).toEqual({ folded: [], shown: [only] });
	});
});

describe("nextTurnNumber", () => {
	it("numbers the first turn of a conversation that has none", () => {
		expect(nextTurnNumber([])).toBe(1);
	});

	it("is one past the newest turn, whatever the length", () => {
		for (const count of [1, 2, TURN_KEEP + 2, 40]) {
			const turns = conversation(count);
			expect(nextTurnNumber(turns)).toBe((turns.at(-1)?.index ?? 0) + 1);
		}
	});

	it("reads the turn's number, not its position in the list", () => {
		expect(nextTurnNumber([turn(41), turn(42)])).toBe(43);
	});
});

describe("awaitingNextTurn", () => {
	const live = "t2";

	it("waits while a send is pending", () => {
		expect(awaitingNextTurn({ pending: true, running: false, activeTurnId: null })).toBe(true);
	});

	it("waits while a run is under way with no turn to write into", () => {
		expect(awaitingNextTurn({ pending: false, running: true, activeTurnId: null })).toBe(true);
	});

	it("says nothing extra while a run has a turn on screen", () => {
		// The streaming turn block carries the loader, so a second one would claim two turns.
		expect(awaitingNextTurn({ pending: false, running: true, activeTurnId: live })).toBe(false);
	});

	it("stays quiet between the low-level runs of one turn", () => {
		// `agent_end` closes one low-level run and the same turn carries on: after a plain
		// answer, after a compaction, after a retry. Reading the list's statuses instead of
		// the id drew "正在准备这一轮…" over work that was still happening.
		expect(awaitingNextTurn({ pending: false, running: true, activeTurnId: live })).toBe(false);
	});

	it("keeps waiting through a steer, and stops when the run is over", () => {
		expect(awaitingNextTurn({ pending: true, running: true, activeTurnId: live })).toBe(true);
		expect(awaitingNextTurn({ pending: false, running: false, activeTurnId: live })).toBe(false);
	});

	it("is quiet when idle", () => {
		expect(awaitingNextTurn({ pending: false, running: false, activeTurnId: null })).toBe(false);
	});
});
