/**
 * What a click that leaves a conversation does with it, and how a switch paints instead.
 *
 * These cases guard a delete: an empty session is disposed of, while one with turns on screen, a
 * busy process or the demo transport is not, and a refused delete leaves the switch working. Each
 * case goes red when its guard leaves `paint/session.ts`.
 */

import { afterEach, describe, expect, it, vi, type Mock } from "vitest";
import type { ConsoleTransport } from "../../web/src/api/client.ts";
import type {
	AuthState,
	BootstrapPayload,
	MessagePage,
	PiMessage,
	ProjectSessions,
	SessionState,
	Turn,
	WorkspaceInfo,
} from "../../web/src/api/types.ts";
import { createPaintActions, type PaintActions } from "../../web/src/state/store/paint/index.ts";
import { consoleReducer } from "../../web/src/state/transcript/reducer.ts";
import { initialState, type Action, type ConsoleState } from "../../web/src/state/model/types.ts";

const CWD = "/work";
const OTHER_CWD = "/other";
const OLD = "/sessions/old.jsonl";
const NEXT = "/sessions/next.jsonl";
const STRIP_MS = 200;

/** One question on disk: enough for a paint to build a turn out of it. */
const SAID: PiMessage = { role: "user", content: "先说一句", timestamp: 1 };

/** The transport members a switch touches, hand-built: one object, no module is mocked. */
interface FakeTransport {
	mode: "bridge" | "demo";
	auth: Mock<() => Promise<AuthState>>;
	bootstrap: Mock<() => Promise<BootstrapPayload>>;
	openSession: Mock<(cwd: string, path: string) => Promise<BootstrapPayload>>;
	openWorkspace: Mock<(path: string) => Promise<BootstrapPayload>>;
	deleteSession: Mock<(path: string) => Promise<ProjectSessions[]>>;
	newSession: Mock<() => Promise<BootstrapPayload>>;
	messagePage: Mock<(before: number) => Promise<MessagePage>>;
	setWorkspace: Mock<(cwd: string | null) => void>;
	setSession: Mock<(file: string | null) => void>;
	stopSession: Mock<(path: string) => Promise<WorkspaceInfo[]>>;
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

/** One older page of thirty messages, as the bridge answers it. */
function olderPage(overrides: Partial<MessagePage> = {}): MessagePage {
	return { messages: [], compactions: [], hasMore: true, oldestOffset: 30, turnOffset: 25, ...overrides };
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
	/** The cell the commands read, so a test can switch conversations while a call is in flight. */
	readonly state: { current: ConsoleState };
}

/** The factory takes the transport, so the fake goes in as the transport: nothing is spied on. */
function harness(stateOverrides: Partial<ConsoleState> = {}, clientOverrides: Partial<FakeTransport> = {}): Harness {
	const client: FakeTransport = {
		mode: "bridge",
		auth: vi.fn(() => Promise.resolve({ required: false, authenticated: true })),
		bootstrap: vi.fn(() => Promise.resolve(payload())),
		openSession: vi.fn(() => Promise.resolve(payload())),
		openWorkspace: vi.fn(() => Promise.resolve(payload())),
		deleteSession: vi.fn(() => Promise.resolve([])),
		newSession: vi.fn(() => Promise.resolve(payload())),
		messagePage: vi.fn(() => Promise.resolve(olderPage())),
		setWorkspace: vi.fn(),
		setSession: vi.fn(),
		stopSession: vi.fn(() => Promise.resolve([])),
		...clientOverrides,
	};
	const actions: Action[] = [];
	const state = { current: painted(stateOverrides) };
	const paint = createPaintActions({
		client: client as unknown as ConsoleTransport,
		dispatch: (action) => {
			actions.push(action);
		},
		state,
		rebuildStream: () => undefined,
	});
	return { actions, client, paint, state };
}

function types(actions: Action[]): string[] {
	return actions.map((action) => action.type);
}

afterEach(() => {
	vi.restoreAllMocks();
	vi.useRealTimers();
});

describe("loading an older page", () => {
	/** A painted session that has older turns behind it. */
	const paged = { oldestOffset: 60, hasMore: true };

	it("asks for the page in front of the one on screen and prepends it", async () => {
		const { client, paint, actions } = harness(paged);
		await paint.commands.loadOlder();

		// One argument: the bridge decides how many whole turns a page carries.
		expect(client.messagePage).toHaveBeenCalledWith(60);
		// The flag goes up, the page goes in, and the flag comes down in one place — the finally.
		expect(types(actions)).toEqual(["set_loading_older", "prepend_older", "set_loading_older"]);
		expect(actions.at(-1)).toMatchObject({ loading: false });
	});

	it("releases the button and says why when the page does not arrive", async () => {
		const { paint, actions } = harness(paged, {
			messagePage: vi.fn(() => Promise.reject(new Error("网络断了"))),
		});
		await paint.commands.loadOlder();

		// The button waits on `loadingOlder`, so a failed page that left it set would wedge the
		// control on 载入中… until the conversation was opened again.
		expect(types(actions)).toEqual(["set_loading_older", "set_stop_feedback", "set_loading_older"]);
		expect(actions.at(-1)).toMatchObject({ type: "set_loading_older", loading: false });
		expect(actions[1]).toMatchObject({ type: "set_stop_feedback" });
		expect((actions[1] as { text: string }).text).toContain("网络断了");
	});

	it("drops a page that arrives after the reader switched conversations", async () => {
		const page = deferred<MessagePage>();
		const { paint, actions, state } = harness(paged, { messagePage: vi.fn(() => page.promise) });

		const loading = paint.commands.loadOlder();
		// The reader clicks another session while the bridge is still parsing this page.
		state.current = painted({ ...paged, session: sessionState({ sessionFile: NEXT }), oldestOffset: 30 });
		page.resolve(olderPage());
		await loading;

		// Prepending it would paste one conversation's turns in front of another's.
		expect(types(actions)).not.toContain("prepend_older");
	});

	it("does nothing when there is no page to load", async () => {
		const { client, paint, actions } = harness({ oldestOffset: 0, hasMore: false });
		await paint.commands.loadOlder();

		expect(client.messagePage).not.toHaveBeenCalled();
		expect(actions).toEqual([]);
	});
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
			["a process is running before its first event arrives", { process: "running" }],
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

	it("paints the session the newest click asked for, not the one that answered first", async () => {
		// A cold session takes a second to start (MCP servers, the model list) and nothing
		// disables the list meanwhile. The slower answer must not paint over the newer click,
		// and the loser must not clear the winner's strip.
		const slow = deferred<BootstrapPayload>();
		const warm = payload({ state: sessionState({ sessionFile: NEXT }) });
		const { actions, paint, state } = harness({}, { openSession: vi.fn((_cwd, path) => (path === NEXT ? Promise.resolve(warm) : slow.promise)) });

		const cold = paint.commands.switchSession(CWD, "/sessions/cold.jsonl");
		await paint.commands.switchSession(CWD, NEXT);
		state.current = painted({ session: sessionState({ sessionFile: NEXT }) });
		slow.resolve(payload({ state: sessionState({ sessionFile: "/sessions/cold.jsonl" }) }));
		await cold;

		const paintedFiles = actions
			.filter((action): action is Extract<Action, { type: "set_session" }> => action.type === "set_session")
			.map((action) => action.payload.state?.sessionFile);
		expect(paintedFiles.at(-1)).toBe(NEXT);
		expect(paintedFiles).not.toContain("/sessions/cold.jsonl");
	});

	it("says the process is gone when the session on screen is stopped", async () => {
		// Without this the console keeps offering model, reasoning and command calls into a
		// process that no longer exists, and the start button refuses to restart it.
		const { actions, paint } = harness({ process: "running" }, { stopSession: vi.fn(() => Promise.resolve([])) });
		await paint.commands.stopSession(OLD);

		expect(actions.filter((action) => action.type === "set_process")).toMatchObject([
			{ type: "set_process", process: "stopped" },
		]);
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

describe("a paint starts nothing", () => {
	/** A project switch lands on a conversation that is only on disk: a stopped payload. */
	const landed = payload({
		project: { cwd: OTHER_CWD, name: "other" },
		state: sessionState({ sessionFile: NEXT, messageCount: 3 }),
		process: "stopped",
	});

	it("paints the conversation a project switch lands on without starting it", async () => {
		// Registering a directory and activating one are the same paint: the console reads the file
		// and stops there. pi is started by the click that asks the conversation to work — a row,
		// ＋, a prompt, a model switch — not by the one that asks what it says. Loading the console
		// already worked this way; these two switches were the exceptions.
		const { actions, client, paint } = harness({}, { openWorkspace: vi.fn(() => Promise.resolve(landed)) });
		await paint.commands.openWorkspace(OTHER_CWD);

		expect(client.openSession).not.toHaveBeenCalled();
		expect(actions.at(-1)).toMatchObject({ type: "hydrate", payload: { process: "stopped" } });
	});

	it("does the same when an existing project is activated", async () => {
		const { actions, client, paint } = harness({}, { bootstrap: vi.fn(() => Promise.resolve(landed)) });
		await paint.commands.activateWorkspace(OTHER_CWD);

		expect(client.openSession).not.toHaveBeenCalled();
		expect(actions.at(-1)).toMatchObject({ type: "hydrate", payload: { process: "stopped" } });
	});

	it("repaints after a login without starting the session it repaints", async () => {
		const { client, paint } = harness({}, { bootstrap: vi.fn(() => Promise.resolve(landed)) });
		await paint.reloadFromBridge();

		// The repaint follows a load that painted a file, a retry that found the bridge again or a
		// project that was just deleted: none of them is a click on a conversation.
		expect(client.openSession).not.toHaveBeenCalled();
	});
});

describe("deleting the conversation on screen", () => {
	it("leaves the project open with nothing in it, and starts nothing", async () => {
		// The bridge answers a delete by listing the project without the session: the next one it
		// has is on screen from this payload, and it is not the one the operator chose.
		const other = sessionState({ sessionFile: NEXT, messageCount: 4 });
		const { actions, paint } = harness({}, {
			bootstrap: vi.fn(() => Promise.resolve(payload({ state: other, messages: [SAID], compactions: [] }))),
		});
		await paint.commands.deleteSession(CWD, OLD);

		const paintedAction = actions.at(-1);
		expect(paintedAction).toBeDefined();
		if (paintedAction?.type !== "set_session") throw new Error("a delete repaints the console");
		// Deleting chooses no successor. The console used to land on whatever the bridge listed
		// first and start it: a process nobody asked for, in a conversation nobody chose.
		expect(paintedAction.payload.state).toBeNull();
		const next = consoleReducer(painted(), paintedAction);
		expect(next.project).toEqual({ cwd: CWD, name: "work" });
		expect(next.session).toBeNull();
		// The turns, the offsets and the page belong to the session that was just deleted.
		expect(next.turns).toEqual([]);
		expect(next.hasMore).toBe(false);
		expect(next.oldestOffset).toBe(0);
	});

	it("starts nothing for it either", async () => {
		// `stopped` is what makes this a guard: a running payload would leave the eager start
		// returning early for the wrong reason, and a delete that spawned the successor would pass.
		const { client, paint } = harness({}, {
			bootstrap: vi.fn(() => Promise.resolve(payload({ state: sessionState({ sessionFile: NEXT }), process: "stopped" }))),
		});
		await paint.commands.deleteSession(CWD, OLD);
		expect(client.deleteSession).toHaveBeenCalledWith(OLD);
		expect(client.openSession).not.toHaveBeenCalled();
	});

	it("repaints nothing when the deleted session was not the one on screen", async () => {
		const { client, actions, paint } = harness();
		await paint.commands.deleteSession(CWD, NEXT);
		expect(client.bootstrap).not.toHaveBeenCalled();
		expect(types(actions)).toEqual(["set_projects"]);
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
