/** Whether a row has to stand in for a turn that has not started yet. */
import { describe, expect, it } from "vitest";
import { awaitingNextTurn } from "../../web/src/features/stream/turn/turnFacts.ts";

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
