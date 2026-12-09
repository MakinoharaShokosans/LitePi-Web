/**
 * Paging a conversation back, end to end: the bridge cuts the page, the console prepends it.
 *
 * The two halves were written a page apart and each was tested on its own — the bridge that its
 * page begins on a question, the console that a prepend is not trimmed — and the seam between
 * them was where the conversation got lost: a page fetched from the wrong offset repeated a turn,
 * a `turnOffset` counted from the page renumbered the whole history, and a cut through a turn drew
 * the work without its question.
 *
 * So this test does not test either half. It asks the server for the next page using the offset
 * the console is holding, feeds the answer through the reducer, and reads the transcript a reader
 * would see: every question once, numbered once, in order.
 */

import { describe, expect, it } from "vitest";
import { transcriptPage, TURNS_PER_PAGE, type SessionTranscript } from "../../server/sessions/index.ts";
import type { BootstrapPayload, PiMessage } from "../../web/src/api/types.ts";
import { consoleReducer, type ConsoleState, initialState } from "../../web/src/state/console-store.tsx";

/**
 * A conversation of `turns` turns, one of them lopsided: a turn is not a fixed number of
 * messages, which is the whole reason a page is cut by turns and not by messages.
 */
function conversation(turns: number): SessionTranscript {
	const messages: PiMessage[] = [];
	let at = 1_000;
	for (let turn = 1; turn <= turns; turn += 1) {
		messages.push({ role: "user", content: `第 ${turn} 问`, timestamp: (at += 1) });
		// Turn 4 is the long one: six tool calls and the assistant messages around them.
		const steps = turn === 4 ? 6 : 1;
		for (let step = 0; step < steps; step += 1) {
			messages.push({
				role: "assistant",
				content: [{ type: "toolCall", id: `c${turn}_${step}`, name: "bash", arguments: { command: "ls" } }],
				timestamp: (at += 1),
			});
			messages.push({
				role: "toolResult",
				toolCallId: `c${turn}_${step}`,
				toolName: "bash",
				content: [{ type: "text", text: "ok" }],
				isError: false,
				timestamp: (at += 1),
			});
		}
		messages.push({ role: "assistant", content: [{ type: "text", text: `答 ${turn}` }], timestamp: (at += 1) });
	}
	return {
		id: "s1",
		cwd: "/work",
		messages,
		compactions: [],
		counts: { user: turns, assistant: 0, toolCalls: 0, toolResults: 0 },
	};
}

function bootstrap(page: ReturnType<typeof transcriptPage>): BootstrapPayload {
	return {
		project: { cwd: "/work", name: "work" },
		workspaces: [],
		projects: [],
		process: "stopped",
		state: {
			sessionId: "s1",
			sessionFile: "/sessions/s1.jsonl",
			thinkingLevel: "off",
			isStreaming: false,
			isCompacting: false,
			autoCompactionEnabled: true,
			messageCount: page.messages.length,
			pendingMessageCount: 0,
		},
		models: [],
		thinkingLevels: ["off"],
		commands: [],
		stats: {
			sessionId: "s1",
			userMessages: 12,
			assistantMessages: 0,
			toolCalls: 0,
			toolResults: 0,
			totalMessages: 0,
			tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
			cost: 0,
		},
		messages: page.messages,
		compactions: page.compactions,
		hasMore: page.hasMore,
		oldestOffset: page.oldestOffset,
		turnOffset: page.turnOffset,
	};
}

/** Paints the newest page, then asks for the next one until the reader has the whole history. */
function pageAllTheWayBack(transcript: SessionTranscript): ConsoleState[] {
	let state = consoleReducer(initialState, {
		type: "hydrate",
		payload: bootstrap(transcriptPage(transcript, transcript.messages.length, TURNS_PER_PAGE)),
	});
	const steps = [state];
	while (state.hasMore) {
		// Exactly what the console does: the offset it is holding is the offset it asks for.
		const page = transcriptPage(transcript, state.oldestOffset, TURNS_PER_PAGE);
		const next = consoleReducer(state, { type: "prepend_older", ...page });
		// A page that does not move the edge would loop forever; the reducer refuses it, and the
		// test refuses to hang on it.
		if (next === state) break;
		state = next;
		steps.push(state);
	}
	return steps;
}

describe("paging a conversation back", () => {
	const transcript = conversation(12);

	it("ends with every question once, numbered once, in order", () => {
		const state = pageAllTheWayBack(transcript).at(-1) as ConsoleState;

		expect(state.turns.map((turn) => turn.index)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
		expect(state.turns.map((turn) => turn.userPrompt)).toEqual(
			Array.from({ length: 12 }, (_, index) => `第 ${index + 1} 问`),
		);
		expect(new Set(state.turns.map((turn) => turn.id)).size).toBe(12);
	});

	it("asks for a page that ends where the painted one begins", () => {
		const steps = pageAllTheWayBack(transcript);

		// Five turns at a time, so three pages: the newest five, five more, and the two left.
		expect(steps.map((state) => state.turns.length)).toEqual([5, 10, 12]);
		for (const state of steps.slice(1)) {
			const offsets = state.turns.map((turn) => turn.offset);
			// No page repeats a message of the one above it: every turn's offset is its own, and
			// the offsets climb with the conversation.
			expect(new Set(offsets).size).toBe(offsets.length);
			expect(offsets).toEqual([...offsets].sort((left, right) => (left ?? 0) - (right ?? 0)));
		}
	});

	it("keeps the long turn whole, whichever page it falls on", () => {
		const state = pageAllTheWayBack(transcript).at(-1) as ConsoleState;
		const fourth = state.turns.find((turn) => turn.index === 4);

		// Turn 4 is six calls and their results: a page cut by message count split it, and the
		// half above the cut was drawn as work with no question over it.
		expect(fourth?.userPrompt).toBe("第 4 问");
		expect(fourth?.entries.filter((entry) => entry.kind === "tool")).toHaveLength(6);
		expect(fourth?.entries.at(-1)?.kind).toBe("markdown");
	});

	it("stops asking when the page reaches the first message", () => {
		const state = pageAllTheWayBack(transcript).at(-1) as ConsoleState;

		expect(state.hasMore).toBe(false);
		expect(state.oldestOffset).toBe(0);
	});
});
