/**
 * Turn numbers are absolute, not per-page: a session painted from a page cut at message 30
 * still opens its next turn as `#26`. Reading the offset as 0 in `nextTurnIndex`, or
 * dropping it in `turnsFromMessages`, relabels a resumed session from `#1` — two rows then
 * claim the same number and the transcript contradicts its own history.
 */

import { describe, expect, it } from "vitest";
import type { PiMessage } from "../../web/src/api/types.ts";
import { consoleReducer } from "../../web/src/state/transcript/reducer.ts";
import { newTurn, nextTurnIndex } from "../../web/src/state/transcript/turns.ts";
import { initialState, type ConsoleState } from "../../web/src/state/model/types.ts";
import { turnsFromMessages } from "../../web/src/state/transcript/wire.ts";

const prompt = (text: string, timestamp: number): PiMessage => ({ role: "user", content: text, timestamp });
/** What a turn produced, so a page can be cut through the middle of one. */
const answer = (text: string, timestamp: number): PiMessage => ({
	role: "assistant",
	content: [{ type: "text", text }],
	timestamp,
});

/** A page of `count` prompts, one turn each, as the bridge hands a transcript over. */
const page = (count: number, firstTimestamp = 1000): PiMessage[] =>
	Array.from({ length: count }, (_, index) => prompt(`第 ${index + 1} 问`, firstTimestamp + index));

/**
 * A painted session: the page on screen, how many turns the session holds before it, and where
 * that page starts in the file. The offset is not zero for a paged session — a page can only be
 * prepended in front of one that starts somewhere.
 */
const painted = (messages: PiMessage[], turnOffset: number, oldestOffset = 60): ConsoleState => ({
	...initialState,
	turns: turnsFromMessages(messages, [], turnOffset),
	turnOffset,
	oldestOffset,
});

describe("nextTurnIndex", () => {
	it("numbers the first turn of a page from the offset it was cut at, not from 1", () => {
		const state = painted([], 25);
		expect(nextTurnIndex(state)).toBe(26);
		expect(newTurn(nextTurnIndex(state), "下一问").id).toBe("turn_26");
	});

	it("counts from the newest painted turn, which already carries the offset", () => {
		const state = painted(page(2), 25);
		expect(state.turns.map((turn) => turn.index)).toEqual([26, 27]);
		expect(nextTurnIndex(state)).toBe(28);
	});

	it("numbers a session painted from its beginning from 1", () => {
		expect(nextTurnIndex(painted([], 0))).toBe(1);
	});
});

describe("turnsFromMessages", () => {
	it("starts a paged conversation at turnOffset + 1 and keeps climbing", () => {
		const turns = turnsFromMessages(page(3), [], 25);
		expect(turns.map((turn) => turn.index)).toEqual([26, 27, 28]);
		expect(turns.map((turn) => turn.id)).toEqual(["turn_26", "turn_27", "turn_28"]);
	});
});

describe("a compaction seam on a page with no turns", () => {
	/** A `/compact` that runs while the session is idle: two events, no turn of its own. */
	const compact = (state: ConsoleState): ConsoleState => {
		const started = consoleReducer(state, {
			type: "apply_events",
			events: [{ type: "compaction_start", reason: "manual" }],
		});
		return consoleReducer(started, {
			type: "apply_events",
			events: [{ type: "compaction_end", reason: "manual", aborted: false, willRetry: false }],
		});
	};

	it("sits at the page offset, because a fold marker is not a turn and takes no number", () => {
		const state = compact(painted([], 25));
		expect(state.turns).toHaveLength(1);
		// `#1` here would have been a claim about a conversation that has 25 turns behind it.
		expect(state.turns[0]?.index).toBe(25);
		expect(state.turns[0]?.userPrompt).toBe("");
	});

	it("leaves the next turn of the page numbered #26, not #2", () => {
		const state = compact(painted([], 25));
		expect(nextTurnIndex(state)).toBe(26);

		const opened = consoleReducer(state, {
			type: "apply_events",
			events: [{ type: "message_start", message: { role: "user", content: "下一问", timestamp: 2000 } }],
		});
		expect(opened.turns.at(-1)?.index).toBe(26);
	});

	it("numbers a send that never landed the same way", () => {
		const state = compact(painted([], 25));
		const failed = consoleReducer(state, { type: "send_failed", text: "下一问", reason: "bridge 没有应答" });
		expect(failed.turns.at(-1)?.index).toBe(26);
	});
});

describe("prepending an older page", () => {
	it("numbers the older turns below the painted ones and renumbers nothing above them", () => {
		const before = painted(page(2, 5000), 25);
		expect(before.turns.map((turn) => turn.index)).toEqual([26, 27]);

		const after = consoleReducer(before, {
			type: "prepend_older",
			messages: page(2, 0),
			compactions: [],
			hasMore: false,
			oldestOffset: 30,
			turnOffset: 23,
		});

		expect(after.turns.map((turn) => turn.index)).toEqual([24, 25, 26, 27]);
		// The turns that were already on screen keep the numbers the reader saw.
		expect(after.turns.slice(-2).map((turn) => turn.index)).toEqual(before.turns.map((turn) => turn.index));
		expect(after.turns.map((turn) => turn.userPrompt)).toEqual(["第 1 问", "第 2 问", "第 1 问", "第 2 问"]);
	});
});

describe("a page that does not reach further back", () => {
	it("is ignored, so a duplicate answer cannot paste a page in twice", () => {
		// Two requests can be in flight for one offset (a second click before React re-renders, a
		// retry). The page that lands second starts no earlier than the one already in, so it adds
		// nothing and must add nothing.
		const paintedState = painted(page(2, 5000), 25);
		const once = consoleReducer(paintedState, {
			type: "prepend_older",
			messages: page(2, 0),
			compactions: [],
			hasMore: true,
			oldestOffset: 30,
			turnOffset: 23,
		});
		const twice = consoleReducer(once, {
			type: "prepend_older",
			messages: page(2, 0),
			compactions: [],
			hasMore: true,
			oldestOffset: 30,
			turnOffset: 23,
		});

		expect(twice).toBe(once);
		expect(twice.turns).toHaveLength(4);
	});
});

describe("a page cut through the middle of a turn", () => {
	it("numbers the continuation with the turn it continues, not one past it", () => {
		// 76 questions came before this page, and the page opens on the work of the 76th: no
		// user message is in it yet, so `turns.length` must not be what numbers the turn.
		const continuation = turnsFromMessages([answer("接着做", 9000)], [], 76);
		expect(continuation.map((turn) => turn.index)).toEqual([76]);
		expect(continuation[0]?.userPrompt).toBe("");
	});

	it("counts the rest of the page from the questions it actually holds", () => {
		const mixed = turnsFromMessages([answer("旧一轮的尾巴", 9000), prompt("新问题", 9001), answer("答", 9002)], [], 76);
		expect(mixed.map((turn) => turn.index)).toEqual([76, 77]);
	});

	it("joins the two halves into one turn when the older page arrives", () => {
		// The bridge pages by message, so one turn can straddle two pages: the question ends the
		// older page, the work it produced opens the newer one. Both halves number 76, and the
		// transcript drew `#76` twice until they were joined.
		const newest = painted([answer("做完了", 9000)], 76);
		expect(newest.turns.map((turn) => turn.index)).toEqual([76]);

		const joined = consoleReducer(newest, {
			type: "prepend_older",
			messages: [prompt("第四问", 8000), answer("开工", 8001)],
			compactions: [],
			hasMore: false,
			oldestOffset: 30,
			turnOffset: 75,
		});

		expect(joined.turns.map((turn) => turn.index)).toEqual([76]);
		expect(joined.turns[0]?.userPrompt).toBe("第四问");
		// The work of both halves is in that one turn, oldest first.
		expect(joined.turns[0]?.entries.map((entry) => (entry.kind === "markdown" ? entry.text : entry.kind))).toEqual([
			"开工",
			"做完了",
		]);
	});
});
