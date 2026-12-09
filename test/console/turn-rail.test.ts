/**
 * The rail is a turn index: one node per turn, each labelled with the number the turn carries.
 * A compaction fold marker is a row in the transcript, not a turn (invariant 9), so it gets no
 * node — a numbered jump target for something that has no number points at nothing.
 */

import { describe, expect, it } from "vitest";
import type { Turn } from "../../web/src/api/types.ts";
import { MAX_TURN_NODES, nodeWindow } from "../../web/src/features/stream/turn/turnFacts.ts";
import { newTurn } from "../../web/src/state/transcript/turns.ts";

/** A finished turn numbered `index`. */
const turn = (index: number): Turn => ({ ...newTurn(index, `第 ${index} 问`), status: "done" });

/** The row a compaction leaves when no turn is on screen: a boundary, not a prompt. */
const seam = (index: number): Turn => ({
	...newTurn(index, ""),
	status: "done",
	entries: [{ id: "c", kind: "compaction", reason: "manual", summary: "摘要" }],
});

describe("nodeWindow", () => {
	it("holds 24 nodes, which is a product number and not a detail of the arithmetic", () => {
		expect(MAX_TURN_NODES).toBe(24);
	});

	it("draws a node per turn and none for a fold marker", () => {
		const windowed = nodeWindow([seam(25), turn(26), turn(27)], null);
		expect(windowed.turns.map((entry) => entry.index)).toEqual([26, 27]);
	});

	it("draws nothing when a fold marker is all that is on screen", () => {
		expect(nodeWindow([seam(25)], null).turns).toEqual([]);
	});

	it("counts the hidden turns without counting the marker", () => {
		const turns = [seam(1), ...Array.from({ length: MAX_TURN_NODES + 2 }, (_, index) => turn(index + 2))];
		const windowed = nodeWindow(turns, turns.at(-1)?.id ?? null);
		// The marker is neither shown nor counted as hidden: the range has to describe turns.
		expect(windowed.hiddenBefore).toBe(2);
		expect(windowed.turns).toHaveLength(MAX_TURN_NODES);
		// Turns 2..27 on the list, so the window ends on 27 and hides 2 and 3.
		expect(windowed.turns.at(-1)?.index).toBe(27);
	});

	it("centres on the active turn, so a jump does not land on a hidden one", () => {
		const turns = Array.from({ length: MAX_TURN_NODES + 4 }, (_, index) => turn(index + 1));
		// Turn 15 of 28 is in the middle: a window pinned to the newest would leave it out.
		const windowed = nodeWindow(turns, turns[14]?.id ?? null);
		expect(windowed.hiddenBefore).toBeGreaterThan(0);
		expect(windowed.hiddenAfter).toBeGreaterThan(0);
		expect(windowed.turns.map((entry) => entry.index)).toContain(15);
		expect(windowed.turns).toHaveLength(MAX_TURN_NODES);
	});

	it("shows the first turns when the active one is near the top", () => {
		const turns = Array.from({ length: MAX_TURN_NODES + 4 }, (_, index) => turn(index + 1));
		const windowed = nodeWindow(turns, turns[1]?.id ?? null);
		expect(windowed.turns[0]?.index).toBe(1);
		expect(windowed.hiddenBefore).toBe(0);
		expect(windowed.hiddenAfter).toBe(4);
	});
});
