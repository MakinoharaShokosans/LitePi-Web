/**
 * The two facts a turn list needs besides its turns: what number the next one wears, and
 * whether a row has to stand in for a turn that has not started yet.
 *
 * There used to be a third — a fold that hid every turn behind the newest three — and it went
 * when each past turn began folding its own middle: a conversation of twenty turns is twenty
 * three-row turns now, and a card that hid them hid three rows each.
 */

import { describe, expect, it } from "vitest";
import type { Turn } from "../../web/src/api/types.ts";
import { awaitingNextTurn, nextTurnNumber } from "../../web/src/features/stream/turn/turnFacts.ts";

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

describe("nextTurnNumber", () => {
	it("numbers the first turn of a conversation that has none", () => {
		expect(nextTurnNumber([])).toBe(1);
	});

	it("is one past the newest turn, whatever the length", () => {
		for (const count of [1, 2, 5, 40]) {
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
