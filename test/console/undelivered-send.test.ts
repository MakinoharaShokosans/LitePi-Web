/**
 * @vitest-environment jsdom
 *
 * Which conversation a send belongs to, and what a late answer is allowed to touch.
 *
 * A send into a project that has no session at all creates one first, so at the moment the
 * prompt goes out the console's state still says "no session" — the render that would carry the
 * new file has not landed. The undelivered timer therefore had nothing to compare against, and
 * three seconds later it wrote `send_failed` and the old draft into whatever conversation was
 * on screen by then. The target is named before the prompt leaves instead.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BootstrapPayload, SessionStats } from "../../web/src/api/types.ts";
import { initialState, type Action, type ConsoleState } from "../../web/src/state/model/types.ts";
import { createConsoleStore, type ConsoleActionCells, type StateCell } from "../../web/src/state/store/actions.ts";
import { consoleReducer } from "../../web/src/state/transcript/reducer.ts";

const CWD = "/work";
const CREATED = "/sessions/created.jsonl";
const OTHER = "/sessions/other.jsonl";

const transport = vi.hoisted(() => ({
	mode: "bridge" as "bridge" | "demo",
	newSession: vi.fn(),
	prompt: vi.fn(),
	setSession: vi.fn(),
	setWorkspace: vi.fn(),
}));

vi.mock("../../web/src/api/client.ts", () => ({ apiClient: transport }));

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

function payload(sessionFile: string): BootstrapPayload {
	return {
		project: { cwd: CWD, name: "work" },
		workspaces: [],
		projects: [],
		process: "running",
		state: {
			sessionId: sessionFile,
			sessionFile,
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
		stats,
		messages: [],
		compactions: [],
	};
}

function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void; reject: (error: unknown) => void } {
	let resolve!: (value: T) => void;
	let reject!: (error: unknown) => void;
	const promise = new Promise<T>((accept, refuse) => {
		resolve = accept;
		reject = refuse;
	});
	return { promise, resolve, reject };
}

/**
 * The provider's wiring, without React: `dispatch` queues an action and `render` applies it.
 *
 * That split is the point. React does not move `stateRef` until it re-renders, so a command
 * that reads it just after dispatching sees the state it was called in — which is exactly the
 * window the undelivered timer used to fall through.
 */
let queued: Action[] = [];
let sent: Action[] = [];
const stateCell: StateCell<ConsoleState> = { current: initialState };

function dispatch(action: Action): void {
	queued.push(action);
	sent.push(action);
}

function render(): void {
	const pending = queued;
	queued = [];
	for (const action of pending) stateCell.current = consoleReducer(stateCell.current, action);
}

const cells: ConsoleActionCells = {
	state: stateCell,
	running: { current: false },
	flushing: { current: false },
	reloading: { current: false },
	sendTimers: { current: new Set<ReturnType<typeof setTimeout>>() },
};

const store = createConsoleStore({ dispatch, cells, rebuildStream: () => undefined });

/** The send-failed actions this store dispatched, narrowed to the one shape with a text. */
type SendFailed = Extract<Action, { type: "send_failed" }>;
const failures = (): SendFailed[] =>
	sent.filter((action): action is SendFailed => action.type === "send_failed");

/** Lets `sendPrompt` finish the awaits it already had: the session, then the prompt. */
async function settle(): Promise<void> {
	for (let round = 0; round < 6; round += 1) await Promise.resolve();
}

beforeEach(() => {
	vi.useFakeTimers();
	vi.clearAllMocks();
	queued = [];
	sent = [];
	stateCell.current = initialState;
	cells.sendTimers.current.clear();
	transport.newSession.mockResolvedValue(payload(CREATED));
});

afterEach(() => {
	for (const timer of cells.sendTimers.current) clearTimeout(timer);
	cells.sendTimers.current.clear();
	vi.useRealTimers();
});

describe("a send that had to create its own session", () => {
	it("names the new session, so a switch before the answer drops the timer", async () => {
		const answer = deferred<void>();
		transport.prompt.mockReturnValue(answer.promise);

		const run = store.actions.sendPrompt("写一个测试");
		await settle();
		render();

		// The conversation the send created is the one on screen, and then it is not.
		expect(stateCell.current.session?.sessionFile).toBe(CREATED);
		expect(stateCell.current.pending).toBe(true);
		dispatch({ type: "set_session", payload: payload(OTHER) });
		render();

		// And the reader writes again, so there is a pending flag of the new session's own for
		// the stale timer to clear — which is the leak, not the error card it also draws.
		const second = deferred<void>();
		transport.prompt.mockReturnValue(second.promise);
		const follow = store.actions.sendPrompt("另一个问题");
		await settle();
		render();
		expect(stateCell.current.pending).toBe(true);

		await vi.advanceTimersByTimeAsync(3000);

		// Only the send that belongs here reports; the one from the conversation left behind is
		// gone, text included.
		expect(failures().map((action) => action.text)).toEqual(["另一个问题"]);
		expect(stateCell.current.session?.sessionFile).toBe(OTHER);

		second.resolve();
		answer.resolve();
		await settle();
		await follow;
		await run;
	});

	it("still reports silence when the reader stayed", async () => {
		const answer = deferred<void>();
		transport.prompt.mockReturnValue(answer.promise);

		const run = store.actions.sendPrompt("写一个测试");
		await settle();
		render();

		await vi.advanceTimersByTimeAsync(3000);

		const [failure] = failures();
		expect(failure).toMatchObject({ text: "写一个测试", reason: expect.stringContaining("3 秒") });
		render();
		// The text goes back to the session that asked, which is the one on screen.
		expect(stateCell.current.draft).toBe("写一个测试");

		answer.resolve();
		await settle();
		await run;
	});

	it("does not paste a refusal into the conversation the reader moved to", async () => {
		const answer = deferred<void>();
		transport.prompt.mockReturnValue(answer.promise);

		const run = store.actions.sendPrompt("写一个测试");
		await settle();
		render();

		dispatch({ type: "set_session", payload: payload(OTHER) });
		render();

		answer.reject(new Error("bridge said no"));
		await settle();
		await run;

		expect(failures()).toHaveLength(0);
		expect(stateCell.current.draft).toBe("");
		expect(stateCell.current.turns).toHaveLength(0);
	});
});

describe("a send from a session that was already painted", () => {
	it("keeps its failure on itself after a switch", async () => {
		dispatch({ type: "hydrate", payload: payload(OTHER) });
		render();
		transport.prompt.mockRejectedValue(new Error("bridge said no"));

		void store.actions.sendPrompt("别的地方");
		await settle();
		// The refusal arrives while this session is still the one on screen.
		render();

		// It belongs here, and here is where it lands.
		expect(failures()).toHaveLength(1);
		expect(stateCell.current.session?.sessionFile).toBe(OTHER);
		expect(stateCell.current.draft).toBe("别的地方");

		// Moving on does not re-deliver it: the other conversation starts with nothing said.
		dispatch({ type: "set_session", payload: payload(CREATED) });
		render();
		expect(failures()).toHaveLength(1);
		expect(stateCell.current.session?.sessionFile).toBe(CREATED);
		expect(stateCell.current.turns).toHaveLength(0);
	});
});
