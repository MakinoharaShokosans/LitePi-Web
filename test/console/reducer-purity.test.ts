/**
 * What a paint does to the link, and what it must not do.
 *
 * A payload says which conversation is on screen; it does not say which transport delivered
 * it. Those used to be the same line in the reducer, which read the transport singleton — so
 * the same state and action produced different state depending on a module the reducer does
 * not own, and a test could not decide the answer.
 */

import { describe, expect, it } from "vitest";
import type { BootstrapPayload, SessionStats } from "../../web/src/api/types.ts";
import { initialState, type ConsoleState } from "../../web/src/state/model/types.ts";
import { consoleReducer } from "../../web/src/state/transcript/reducer.ts";

const stats: SessionStats = {
	sessionId: "s1",
	userMessages: 0,
	assistantMessages: 0,
	toolCalls: 0,
	toolResults: 0,
	totalMessages: 0,
	tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
	cost: 0,
};

function payload(): BootstrapPayload {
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
			messageCount: 3,
			pendingMessageCount: 0,
		},
		models: [],
		thinkingLevels: ["off"],
		commands: [],
		stats,
		messages: [],
		compactions: [],
	};
}

describe("a paint and the link", () => {
	it("paints the conversation without claiming to know who answered", () => {
		const painted = consoleReducer(initialState, { type: "hydrate", payload: payload() });

		// The tab has not been told yet: `set_connection` is what says bridge or demo.
		expect(painted.connection).toBe("connecting");
		expect(painted.paintedOnce).toBe(true);
		expect(painted.project?.cwd).toBe("/work");
	});

	it("leaves the status the connection callback chose exactly where it was", () => {
		for (const connection of ["bridge", "demo", "reconnecting"] as const) {
			const before: ConsoleState = { ...initialState, connection };
			expect(consoleReducer(before, { type: "hydrate", payload: payload() }).connection).toBe(connection);
			// `set_session` is the same paint by another name, so it inherits the same rule.
			expect(consoleReducer(before, { type: "set_session", payload: payload() }).connection).toBe(connection);
		}
	});

	it("lets the connection callback move it", () => {
		expect(consoleReducer(initialState, { type: "set_connection", connection: "demo" }).connection).toBe("demo");
		expect(consoleReducer(initialState, { type: "set_connection", connection: "bridge" }).connection).toBe("bridge");
	});

	it("keeps the decision out of the payload", () => {
		// Two paints of the same conversation from a state that has not heard from the link:
		// identical results, because nothing in the reducer reads the transport any more.
		const first = consoleReducer(initialState, { type: "hydrate", payload: payload() });
		const second = consoleReducer(initialState, { type: "hydrate", payload: payload() });
		expect(second).toEqual(first);
	});
});
