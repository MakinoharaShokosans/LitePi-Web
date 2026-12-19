/**
 * The ten-turn display window: the transcript renders the newest ten turns, while state retains
 * every turn so history and context are never deleted by presentation limits.
 */

import { describe, expect, it } from "vitest";
import type { BootstrapPayload, PiEvent, PiMessage } from "../../web/src/api/types.ts";
import {
	consoleReducer,
	type ConsoleState,
	initialState,
	MAX_TURNS,
} from "../../web/src/state/console-store.tsx";

function bootstrap(overrides: Partial<BootstrapPayload> = {}): BootstrapPayload {
	return {
		project: { cwd: "/work", name: "work" },
		workspaces: [],
		projects: [],
		process: "running",
		state: {
			sessionId: "s1",
			sessionFile: "/sessions/s1.jsonl",
			thinkingLevel: "off",
			isStreaming: false,
			isCompacting: false,
			autoCompactionEnabled: true,
			messageCount: 0,
			pendingMessageCount: 0,
		},
		models: [],
		thinkingLevels: ["off"],
		commands: [],
		stats: {
			sessionId: "s1",
			userMessages: 0,
			assistantMessages: 0,
			toolCalls: 0,
			toolResults: 0,
			totalMessages: 0,
			tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
			cost: 0,
		},
		messages: [],
		compactions: [],
		...overrides,
	};
}

const question = (text: string, at: number): PiMessage => ({ role: "user", content: text, timestamp: at });

/** A turn opened by one question and answered in one line. */
const asked = (text: string, at: number): PiEvent[] => [
	{ type: "message_start", message: { role: "user", content: text, timestamp: at } },
	{ type: "message_start", message: { role: "assistant", content: [], timestamp: at + 1 } },
	{
		type: "message_update",
		usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2, cost: { total: 0 } },
		assistantMessageEvent: { type: "text_delta", contentIndex: 0, delta: "好" },
	},
	{ type: "agent_settled", aborted: false },
];

function apply(state: ConsoleState, events: PiEvent[]): ConsoleState {
	return events.reduce((current, event) => consoleReducer(current, { type: "apply_event", event }), state);
}

/** A painted page of ten turns, as the bridge sends one. */
function painted(pageOffset = 0): ConsoleState {
	const messages: PiMessage[] = [];
	for (let turn = 0; turn < 10; turn += 1) {
		messages.push(question(`第 ${turn + 1} 问`, 1000 + turn * 10));
		messages.push({ role: "assistant", content: [{ type: "text", text: `答 ${turn + 1}` }], timestamp: 1001 + turn * 10 });
	}
	return consoleReducer(initialState, {
		type: "hydrate",
		payload: bootstrap({ messages, oldestOffset: pageOffset, hasMore: pageOffset > 0, turnOffset: 0 }),
	});
}

describe("the ten-turn display window", () => {
	it("uses ten as the display limit while retaining the painted history", () => {
		expect(MAX_TURNS).toBe(10);
		expect(painted().turns).toHaveLength(10);
	});

	it("keeps the complete state history when an eleventh turn arrives", () => {
		const state = apply(painted(), asked("第 11 问", 2000));
		expect(state.turns).toHaveLength(11);
		expect(state.turns.at(-1)?.userPrompt).toBe("第 11 问");
	});

	it("retains every turn as the conversation continues", () => {
		let state = painted();
		for (let turn = 11; turn <= 13; turn += 1) state = apply(state, asked(`第 ${turn} 问`, 2000 + turn));
		expect(state.turns.map((turn) => turn.index)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
	});

	it("keeps paging metadata independent from the display limit", () => {
		const state = apply(painted(10), asked("第 11 问", 2000));
		expect(state.hasMore).toBe(true);
		expect(state.oldestOffset).toBe(10);
	});

	it("does not trim turns explicitly prepended by the reader", () => {
		const paged = consoleReducer(painted(10), {
			type: "prepend_older",
			messages: [question("第 0 问", 900)],
			compactions: [],
			hasMore: false,
			oldestOffset: 0,
			turnOffset: 0,
		});
		expect(paged.turns.length).toBe(11);
	});
});
