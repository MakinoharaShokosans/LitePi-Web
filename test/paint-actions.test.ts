/**
 * What a click that leaves a conversation does with it, and how a switch paints instead.
 *
 * These cases guard a delete: an empty session is disposed of, while one with turns on screen, a
 * busy process or the demo transport is not, and a refused delete leaves the switch working. Each
 * case goes red when its guard leaves `paint-actions.ts`.
 */

import { afterEach, describe, expect, it, vi, type Mock } from "vitest";
import type { ConsoleTransport } from "../web/src/api/client.ts";
import type { BootstrapPayload, ProjectSessions, SessionState, Turn } from "../web/src/api/types.ts";
import { createPaintActions, type PaintActions } from "../web/src/state/paint-actions.ts";
import { consoleReducer } from "../web/src/state/reducer.ts";
import { initialState, type Action, type ConsoleState } from "../web/src/state/types.ts";

const CWD = "/work";
const OLD = "/sessions/old.jsonl";
const NEXT = "/sessions/next.jsonl";
const STRIP_MS = 200;

/** The transport members a switch touches, hand-built: one object, no module is mocked. */
interface FakeTransport {
	mode: "bridge" | "demo";
	bootstrap: Mock<() => Promise<BootstrapPayload>>;
	openSession: Mock<(cwd: string, path: string) => Promise<BootstrapPayload>>;
	deleteSession: Mock<(path: string) => Promise<ProjectSessions[]>>;
	newSession: Mock<() => Promise<BootstrapPayload>>;
	setWorkspace: Mock<(cwd: string | null) => void>;
	setSession: Mock<(file: string | null) => void>;
}

function sessionState(overrides: Partial<SessionState> = {}): SessionState {
	return {
		sessionId: "s1", sessionFile: OLD, thinkingLevel: "off",
		isStreaming: false, isCompacting: false, autoCompactionEnabled: true,
		messageCount: 0, pendingMessageCount: 0,
		...overrides,
	};
}

function payload(overrides: Partial<BootstrapPayload> = {}): BootstrapPayload {
	return {
		project: { cwd: CWD, name: "work" },
		workspaces: [],
		projects: [],
		process: "running",
		state: sessionState(),
		models: [],
		thinkingLevels: ["off"],
		commands: [],
		stats: {
			sessionId: "s1", userMessages: 0, assistantMessages: 0, toolCalls: 0,
			toolResults: 0, totalMessages: 0, cost: 0,
			tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
		},
		messages: [],
		compactions: [],
		...overrides,
	};
}

/** The state of the latest render, as the provider holds it: an empty session on screen. */
function painted(overrides: Partial<ConsoleState> = {}): ConsoleState {
	return { ...initialState, project: { cwd: CWD, name: "work" }, session: sessionState(), ...overrides };
}

/** A promise the test settles by hand, standing in for a bridge call still in flight. */
function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
	let resolve: (value: T) => void = () => undefined;
	const promise = new Promise<T>((fulfill) => {
		resolve = fulfill;
	});
	return { promise, resolve };
}

interface Harness {
	readonly client: FakeTransport;
	readonly paint: PaintActions;
	readonly actions: Action[];
}

/** The factory takes the transport, so the fake goes in as the transport: nothing is spied on. */
function harness(stateOverrides: Partial<ConsoleState> = {}, clientOverrides: Partial<FakeTransport> = {}): Harness {
	const client: FakeTransport = {
		mode: "bridge",
		bootstrap: vi.fn(() => Promise.resolve(payload())),
		openSession: vi.fn(() => Promise.resolve(payload())),
		deleteSession: vi.fn(() => Promise.resolve([])),
		newSession: vi.fn(() => Promise.resolve(payload())),
		setWorkspace: vi.fn(),
		setSession: vi.fn(),
		...clientOverrides,
	};
	const actions: Action[] = [];
	const paint = createPaintActions({
		client: client as unknown as ConsoleTransport,
		dispatch: (action) => {
			actions.push(action);
		},
		state: { current: painted(stateOverrides) },
		rebuildStream: () => undefined,
	});
	return { actions, client, paint };
}

function types(actions: Action[]): string[] {
	return actions.map((action) => action.type);
}

afterEach(() => {
	vi.restoreAllMocks();
	vi.useRealTimers();
});

describe("createPaintActions", () => {
	it("deletes the empty session a switch leaves behind", async () => {
		const { client, paint } = harness();
		await paint.commands.switchSession(CWD, NEXT);
		expect(client.deleteSession).toHaveBeenCalledTimes(1);
		expect(client.deleteSession).toHaveBeenCalledWith(OLD);
	});

	it("keeps an empty-looking session that has turns on screen", async () => {
		const turn: Turn = { id: "t1", index: 1, userPrompt: "do the thing", entries: [], status: "done", elapsedMs: 0, startedAt: 1 };
		const { client, paint } = harness({ turns: [turn] });
		await paint.commands.switchSession(CWD, NEXT);
		expect(client.deleteSession).not.toHaveBeenCalled();
	});

	it("keeps a session whose file already holds messages", async () => {
		const { client, paint } = harness({ session: sessionState({ messageCount: 3 }) });
		await paint.commands.switchSession(CWD, NEXT);
		expect(client.deleteSession).not.toHaveBeenCalled();
	});

	it("keeps the session while it is busy", async () => {
		const busy: Array<[string, Partial<ConsoleState>]> = [
			["a turn is running", { running: true }],
			["a send is pending", { pending: true }],
			["the process is streaming", { session: sessionState({ isStreaming: true }) }],
			["a compaction is running", { session: sessionState({ isCompacting: true }) }],
		];
		for (const [why, overrides] of busy) {
			const { client, paint } = harness(overrides);
			await paint.commands.switchSession(CWD, NEXT);
			expect(client.deleteSession, why).not.toHaveBeenCalled();
		}
	});

	it("keeps the one conversation the demo transport has", async () => {
		const { client, paint } = harness({}, { mode: "demo" });
		await paint.commands.switchSession(CWD, NEXT);
		expect(client.deleteSession).not.toHaveBeenCalled();
	});

	it("switches anyway when the bridge refuses the delete", async () => {
		const refused = vi.fn<(path: string) => Promise<ProjectSessions[]>>(() => Promise.reject(new Error("no such session")));
		const { actions, client, paint } = harness({}, { deleteSession: refused });

		await expect(paint.commands.switchSession(CWD, NEXT)).resolves.toBeUndefined();

		expect(client.deleteSession).toHaveBeenCalledWith(OLD);
		expect(types(actions)).not.toContain("set_stop_feedback");
		expect(client.openSession).toHaveBeenCalledWith(CWD, NEXT);
		expect(types(actions)).toContain("end_open");
	});

	it("paints the file on screen before the process answers", async () => {
		const boot = deferred<BootstrapPayload>();
		const open = deferred<BootstrapPayload>();
		const { actions, client, paint } = harness({}, {
			bootstrap: vi.fn(() => boot.promise),
			openSession: vi.fn(() => open.promise),
		});
		vi.useFakeTimers();

		const switching = paint.commands.switchSession(CWD, NEXT);
		// The strip exists only while the process is still thinking, so it is what proves the
		// file paint went out first.
		await vi.advanceTimersByTimeAsync(STRIP_MS);
		expect(types(actions)).toEqual(["begin_open"]);

		boot.resolve(payload({ state: sessionState({ sessionId: "boot", sessionFile: NEXT }) }));
		await vi.advanceTimersByTimeAsync(0);
		expect(types(actions)).toEqual(["begin_open", "set_session"]);
		expect(client.bootstrap).toHaveBeenCalledTimes(1);
		expect(client.openSession).toHaveBeenCalledWith(CWD, NEXT);
		// `openSession` is awaited: the strip stays up while it is unanswered.
		expect(types(actions)).not.toContain("end_open");

		open.resolve(payload({ state: sessionState({ sessionId: "opened", sessionFile: NEXT }) }));
		await switching;

		const order = types(actions);
		expect(order.indexOf("end_open")).toBeGreaterThan(order.lastIndexOf("set_session"));
		const folded = actions.reduce(consoleReducer, initialState);
		expect(folded.opening).toBeNull();
		expect(folded.session?.sessionFile).toBe(NEXT);
	});

	it("says nothing for the first 200ms of a slow switch", async () => {
		const open = deferred<BootstrapPayload>();
		const { actions, paint } = harness({}, { openSession: vi.fn(() => open.promise) });
		vi.useFakeTimers();

		const switching = paint.commands.switchSession(CWD, NEXT);
		await vi.advanceTimersByTimeAsync(STRIP_MS - 1);
		expect(types(actions)).not.toContain("begin_open");
		await vi.advanceTimersByTimeAsync(51);
		expect(types(actions)).toContain("begin_open");

		open.resolve(payload({ state: sessionState({ sessionFile: NEXT }) }));
		await switching;
		expect(types(actions)).toContain("end_open");
	});
});

describe("starting a new conversation", () => {
	const spoken: Turn = { id: "t1", index: 1, userPrompt: "先说一句", entries: [], status: "done", elapsedMs: 0, startedAt: 1 };

	it("reuses the empty conversation on screen instead of leaving a second one behind", async () => {
		const { client, paint } = harness({ session: sessionState({ messageCount: 0 }) });
		await paint.commands.newSession();
		expect(client.newSession).not.toHaveBeenCalled();
	});

	it("starts one after the empty conversation was spoken into", async () => {
		// `messageCount` is the number bootstrap handed over; a turn does not rewrite it. A guard
		// that trusted the count alone still believed the conversation was empty and returned
		// while the process was running, so the + button did nothing at all.
		const { actions, client, paint } = harness({
			session: sessionState({ messageCount: 0, isStreaming: false }),
			turns: [spoken],
			process: "running",
		});
		await paint.commands.newSession();
		expect(client.newSession).toHaveBeenCalledTimes(1);
		expect(client.setWorkspace).toHaveBeenCalledWith(CWD);
		expect(types(actions)).toContain("set_session");
	});
});
