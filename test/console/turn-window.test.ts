/**
 * The five-turn window: the transcript is a queue, not a growing list.
 *
 * A console left open all afternoon used to keep every turn it had ever been sent — five, then
 * forty, each with its own tool cards and clusters, all still in the DOM. The window is five
 * top-level turns, and a sixth pushes the oldest out, so what is in memory is what a reader can
 * reach without asking for more.
 *
 * Paging back is the exception that proves it: the reader asked for more, so a prepend is not
 * trimmed. The window closes again on the next turn, which is what "the newest five" means.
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

/** A painted page of five turns, as the bridge sends one. */
function painted(pageOffset = 0): ConsoleState {
	const messages: PiMessage[] = [];
	for (let turn = 0; turn < 5; turn += 1) {
		messages.push(question(`第 ${turn + 1} 问`, 1000 + turn * 10));
		messages.push({ role: "assistant", content: [{ type: "text", text: `答 ${turn + 1}` }], timestamp: 1001 + turn * 10 });
	}
	return consoleReducer(initialState, {
		type: "hydrate",
		payload: bootstrap({ messages, oldestOffset: pageOffset, hasMore: pageOffset > 0, turnOffset: 0 }),
	});
}

describe("the five-turn window", () => {
	it("holds five turns, not one more", () => {
		expect(MAX_TURNS).toBe(5);
		expect(painted().turns).toHaveLength(5);
	});

	it("pushes the oldest turn out when a sixth arrives", () => {
		const state = apply(painted(), asked("第 6 问", 2000));
		expect(state.turns).toHaveLength(5);
		expect(state.turns.map((turn) => turn.index)).toEqual([2, 3, 4, 5, 6]);
		expect(state.turns.at(-1)?.userPrompt).toBe("第 6 问");
	});

	it("keeps the newest five, so the window follows the conversation", () => {
		let state = painted();
		for (let turn = 6; turn <= 8; turn += 1) state = apply(state, asked(`第 ${turn} 问`, 2000 + turn));
		expect(state.turns.map((turn) => turn.index)).toEqual([4, 5, 6, 7, 8]);
	});

	it("says there is more once it has dropped something, and moves the page back with it", () => {
		// The page starts at message 10 of the file, so its turns begin at 10, 12, 14, 16, 18.
		const state = apply(painted(10), asked("第 6 问", 2000));
		// The turns that fell out are above the window: loading again must start where the window
		// now begins, or the next page would overlap what is on screen.
		expect(state.hasMore).toBe(true);
		expect(state.oldestOffset).toBe(state.turns[0]?.offset);
		expect(state.oldestOffset).toBe(12);
	});

	it("does not trim what the reader asked for", () => {
		// Paging back is an explicit request: the window holds ten turns until the next one starts.
		const paged = consoleReducer(painted(10), {
			type: "prepend_older",
			messages: [question("第 0 问", 900)],
			compactions: [],
			hasMore: false,
			oldestOffset: 0,
			turnOffset: 0,
		});
		expect(paged.turns.length).toBe(6);
	});

	it("closes again on the next turn, because that is what the newest five means", () => {
		const paged = consoleReducer(painted(10), {
			type: "prepend_older",
			messages: [question("第 0 问", 900)],
			compactions: [],
			hasMore: false,
			oldestOffset: 0,
			turnOffset: 0,
		});
		const state = apply(paged, asked("第 6 问", 2000));
		expect(state.turns).toHaveLength(5);
		expect(state.turns.at(-1)?.userPrompt).toBe("第 6 问");
	});
});
