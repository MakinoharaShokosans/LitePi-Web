/**
 * The gate in front of the event stream: the password question, and nothing else.
 *
 * The session used to be part of it — a tab did not subscribe until a conversation had
 * painted — so every switch tore the `EventSource` down and built another, and the frames that
 * arrived while the replacement connected were dropped. The cases below are one assertion
 * repeated: the gate cannot tell one conversation from another, so nothing about the
 * transcript can close the stream.
 */

import { describe, expect, it } from "vitest";
import type { SessionState } from "../../web/src/api/types.ts";
import { connectedStatus, mayTalkToBridge } from "../../web/src/state/model/bridge-gate.ts";
import { initialState, type ConsoleState } from "../../web/src/state/model/types.ts";

function state(overrides: Partial<ConsoleState> = {}): ConsoleState {
	return { ...initialState, ...overrides };
}

function session(time: number): SessionState {
	return {
		sessionId: `s${time}`,
		sessionFile: `/sessions/s${time}.jsonl`,
		thinkingLevel: "off",
		isStreaming: false,
		isCompacting: false,
		autoCompactionEnabled: true,
		messageCount: time,
		pendingMessageCount: 0,
	};
}

const OPEN = { authKnown: true, auth: { required: false, authenticated: true } };

describe("whether this tab may hold the stream", () => {
	it("says no before the cookie question is answered", () => {
		// A stream opened first is a 401, and the tab reads that as a lost link.
		expect(mayTalkToBridge(state({ authKnown: false }))).toBe(false);
	});

	it("says yes to a bridge that needs no password", () => {
		expect(mayTalkToBridge(state(OPEN))).toBe(true);
	});

	it("says no to a bridge whose password has not been given yet", () => {
		expect(mayTalkToBridge(state({ authKnown: true, auth: { required: true, authenticated: false } }))).toBe(false);
	});

	it("says yes once the password was accepted", () => {
		expect(mayTalkToBridge(state({ authKnown: true, auth: { required: true, authenticated: true } }))).toBe(true);
	});
});

describe("what the gate is not allowed to look at", () => {
	it("does not change when the painted session changes", () => {
		const empty = state(OPEN);
		const first = state({ ...OPEN, session: session(1) });
		const second = state({ ...OPEN, session: session(2) });
		const swapped = state({ ...OPEN, session: session(1), project: { cwd: "/elsewhere", name: "elsewhere" } });

		const answers = [empty, first, second, swapped].map((candidate) => mayTalkToBridge(candidate));
		// One answer for all four: a switch is not a reason to rebuild the stream.
		expect(answers).toEqual([true, true, true, true]);
	});

	it("stays open when the paint lands on a project with no session at all", () => {
		// The one state the old guard refused to subscribe in, and the one where a new session
		// is created: a stream that opened only after the first paint missed the creation.
		expect(mayTalkToBridge(state({ ...OPEN, session: null, project: { cwd: "/work", name: "work" } }))).toBe(true);
	});

	it("is unaffected by how much of the conversation is on screen", () => {
		expect(mayTalkToBridge(state({ ...OPEN, turns: [], paintedOnce: false }))).toBe(true);
		expect(mayTalkToBridge(state({ ...OPEN, turns: [], paintedOnce: true }))).toBe(true);
	});
});

describe("the status a transport earns", () => {
	it("names the two transports by what they are", () => {
		expect(connectedStatus("bridge")).toBe("bridge");
		expect(connectedStatus("demo")).toBe("demo");
	});
});
