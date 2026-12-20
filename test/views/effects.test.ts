/**
 * @vitest-environment jsdom
 *
 * The store's side effects: what paints on mount, what the page itself carries, and the tab
 * that fell back to the demo looking for its bridge again.
 *
 * These are the rules a reader never sees written down — the theme attribute, the title an
 * extension borrows, the session remembered for the next visit, the queue that survives a
 * reload — plus the one loop in the console that schedules itself.
 */

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BootstrapPayload, PiEvent } from "../../web/src/api/types.ts";
import { ConsoleProvider, useConsole } from "../../web/src/state/console-store.tsx";
import { stubLayoutApis } from "../dom-stubs.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
stubLayoutApis();

const CWD = "/work";
const SESSION = "/work/a.jsonl";

const stats = {
	sessionId: "s1",
	userMessages: 0,
	assistantMessages: 0,
	toolCalls: 0,
	toolResults: 0,
	totalMessages: 0,
	tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
	cost: 0,
};

function payload(overrides: Partial<BootstrapPayload> = {}): BootstrapPayload {
	return {
		project: { cwd: CWD, name: "work" },
		workspaces: [],
		projects: [],
		process: "running",
		state: {
			sessionId: "s1",
			sessionFile: SESSION,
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
		...overrides,
	};
}

const bridge = vi.hoisted(() => ({
	mode: "bridge" as "bridge" | "demo",
	reset: vi.fn(),
	auth: vi.fn(async () => ({ required: false, authenticated: true })),
	bootstrap: vi.fn(),
	openSession: vi.fn(async () => payload()),
	syncProviderModels: vi.fn(async () => ({ changed: false })),
	setWorkspace: vi.fn(),
	setSession: vi.fn(),
	workspaces: vi.fn(async () => []),
	sessions: vi.fn(async () => []),
	files: vi.fn(async () => ({ files: [], truncated: false })),
	preflight: vi.fn(async () => ({ ok: true, ranAt: "", durationMs: 0, checks: [], changes: [], unmounted: [] })),
	liveState: vi.fn(async () => ({ stats })),
	abort: vi.fn(),
	subscribe: vi.fn((_onEvent: (event: PiEvent, workspace?: string, session?: string) => void, onLink?: (up: boolean) => void) => {
		onLink?.(true);
		return () => undefined;
	}),
}));

vi.mock("../../web/src/api/client.ts", () => ({ apiClient: bridge }));

let root: ReturnType<typeof createRoot> | null = null;
let container: HTMLDivElement | null = null;
let console_: ReturnType<typeof useConsole> | null = null;
let listeners: Array<(event: PiEvent, workspace?: string, session?: string) => void> = [];
/** True while a test is running on fake timers, so the frame flush knows how to wait. */
let faked = false;

function Probe(): null {
	console_ = useConsole();
	return null;
}

async function settle(): Promise<void> {
	for (let round = 0; round < 3; round += 1) {
		await act(async () => {
			await Promise.resolve();
		});
	}
}

async function mount(): Promise<void> {
	container = document.createElement("div");
	root = createRoot(container);
	await act(async () => {
		root?.render(createElement(ConsoleProvider, null, createElement(Probe)));
	});
	await settle();
}

/** Lets the frame batcher draw what it was handed: it flushes on an animation frame. */
async function flush(): Promise<void> {
	await act(async () => {
		// Under fake timers the frame has to be advanced into existence, or it never comes.
		if (faked) await vi.advanceTimersByTimeAsync(20);
		else await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
	});
	await settle();
}

async function frame(event: PiEvent): Promise<void> {
	await act(async () => {
		for (const listener of listeners) listener(event, CWD, SESSION);
	});
	await flush();
}

const stored = (key: string): string | null => localStorage.getItem(key);

beforeEach(() => {
	vi.clearAllMocks();
	localStorage.clear();
	document.documentElement.removeAttribute("data-theme");
	document.title = "LitePi";
	bridge.mode = "bridge";
	bridge.bootstrap.mockResolvedValue(payload());
	bridge.auth.mockResolvedValue({ required: false, authenticated: true });
	listeners = [];
	bridge.subscribe.mockImplementation(
		(onEvent: (event: PiEvent, workspace?: string, session?: string) => void, onLink?: (up: boolean) => void) => {
			listeners.push(onEvent);
			onLink?.(true);
			return () => {
				listeners = listeners.filter((listener) => listener !== onEvent);
			};
		},
	);
});

afterEach(() => {
	act(() => root?.unmount());
	root = null;
	container = null;
	console_ = null;
	faked = false;
	vi.useRealTimers();
});

describe("what the page carries", () => {
	it("starts the first stopped bridge session after painting it", async () => {
		bridge.bootstrap.mockResolvedValue(payload({ process: "stopped" }));
		await mount();
		await settle();
		expect(bridge.openSession).toHaveBeenCalledWith(CWD, SESSION);
	});

	it("puts the theme on the document, where the stylesheet reads it", async () => {
		await mount();
		expect(document.documentElement.getAttribute("data-theme")).toBe("light");

		await act(async () => console_?.toggleTheme());
		await flush();

		expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
	});

	it("lets an extension borrow the title and gives it back", async () => {
		await mount();
		expect(document.title).toBe("LitePi");

		await frame({ type: "extension_ui_request", method: "setTitle", id: "e1", title: "评审中" } as PiEvent);
		expect(document.title).toBe("评审中");

		await frame({ type: "extension_ui_request", method: "setTitle", id: "e2", title: "" } as PiEvent);
		// Clearing restores the page's own title, not an empty tab.
		expect(document.title).toBe("LitePi");
	});

	it("remembers the session a workspace was painted at", async () => {
		await mount();

		expect(JSON.parse(stored("litepi:last-session") ?? "{}")).toEqual({ [CWD]: SESSION });
	});

	it("keeps a queued prompt across a reload", async () => {
		await mount();
		await frame({ type: "agent_start" });
		await act(async () => {
			await console_?.sendPrompt("等这轮结束", {});
		});
		await flush();

		expect(console_?.state.localQueue.map((item) => item.text)).toEqual(["等这轮结束"]);
		expect(JSON.parse(stored(`litepi:queue:${SESSION}`) ?? "[]")).toHaveLength(1);

		await act(async () => console_?.queueClear());
		await flush();

		// An empty queue is the absence of the key, so a reload has nothing to restore.
		expect(stored(`litepi:queue:${SESSION}`)).toBeNull();
	});
});

describe("the password question", () => {
	it("comes before the paint, and a refused answer paints nothing", async () => {
		bridge.auth.mockResolvedValue({ required: true, authenticated: false });
		await mount();

		// Without the cookie every other call is a 401 and the console would have nothing to show.
		expect(bridge.bootstrap).not.toHaveBeenCalled();
		expect(console_?.state.authKnown).toBe(true);
		expect(console_?.state.auth.authenticated).toBe(false);
	});
});

describe("a tab that landed on the demo", () => {
	it("looks for the bridge again, backing off from five seconds to thirty", async () => {
		vi.useFakeTimers();
		faked = true;
		bridge.mode = "demo";
		bridge.bootstrap.mockResolvedValue(payload());
		await mount();
		await act(async () => {
			await vi.advanceTimersByTimeAsync(0);
		});
		expect(console_?.state.connection).toBe("demo");
		const first = bridge.bootstrap.mock.calls.length;

		await act(async () => {
			await vi.advanceTimersByTimeAsync(4_999);
		});
		expect(bridge.bootstrap.mock.calls.length).toBe(first);

		await act(async () => {
			await vi.advanceTimersByTimeAsync(1);
		});
		expect(bridge.bootstrap.mock.calls.length).toBe(first + 1);

		// Ten seconds after that, not five: a bridge that is not there yet stays not there.
		await act(async () => {
			await vi.advanceTimersByTimeAsync(10_000);
		});
		expect(bridge.bootstrap.mock.calls.length).toBe(first + 2);

		await act(async () => {
			await vi.advanceTimersByTimeAsync(20_000);
		});
		expect(bridge.bootstrap.mock.calls.length).toBe(first + 3);

		// And then every thirty seconds, never faster.
		await act(async () => {
			await vi.advanceTimersByTimeAsync(60_000);
		});
		expect(bridge.bootstrap.mock.calls.length).toBe(first + 5);
	});

	it("stops for good the moment a real bridge answers", async () => {
		vi.useFakeTimers();
		faked = true;
		bridge.mode = "demo";
		let probes = 0;
		bridge.bootstrap.mockImplementation(async () => {
			probes += 1;
			// The first paint is the demo's; the probe after it is the one that finds a bridge.
			if (probes > 1) bridge.mode = "bridge";
			return payload();
		});
		await mount();
		await act(async () => {
			await vi.advanceTimersByTimeAsync(5_000);
		});
		await flush();
		const reached = bridge.bootstrap.mock.calls.length;

		expect(console_?.state.stopFeedback).toBe("已连接 bridge");

		await act(async () => {
			await vi.advanceTimersByTimeAsync(120_000);
		});

		// One probe found it; a second would be a tab that keeps asking a question it answered.
		expect(bridge.bootstrap.mock.calls.length).toBe(reached);
	});
});

describe("a session that was deleted in another tab", () => {
	it("is replaced by the one this workspace was last at", async () => {
		await mount();
		localStorage.setItem("litepi:last-session", JSON.stringify({ [CWD]: SESSION }));
		bridge.sessions.mockResolvedValue([]);
		bridge.bootstrap.mockResolvedValue(payload({ state: { ...payload().state!, sessionFile: undefined } }));
		const before = bridge.bootstrap.mock.calls.length;

		await frame({ type: "sessions_changed", workspace: CWD } as unknown as PiEvent);
		await flush();

		// The painted session is gone from every list, so the console has to repaint rather than
		// keep a transcript whose file nobody lists.
		expect(bridge.bootstrap.mock.calls.length).toBe(before + 1);
		expect(bridge.setSession).toHaveBeenCalledWith(null);
	});
});

describe("the event stream", () => {
	/**
	 * A project with no conversation yet is a real state, and it used to close the stream: the
	 * subscription's guard read `session === null`, so opening one tore the `EventSource` down
	 * and switching back built another. The frames that arrived while it reconnected were
	 * dropped — including a turn still running in the conversation being left.
	 */
	it("is one stream for the whole tab, however many sessions are painted", async () => {
		await mount();
		expect(bridge.subscribe).toHaveBeenCalledTimes(1);

		// A project that holds no session at all: the conversation goes away, the link does not.
		bridge.bootstrap.mockResolvedValue(
			payload({ project: { cwd: "/empty", name: "empty" }, state: null, process: "stopped" }),
		);
		await act(async () => {
			await console_?.activateWorkspace("/empty");
		});
		await settle();
		expect(console_?.state.session).toBe(null);
		expect(bridge.subscribe).toHaveBeenCalledTimes(1);

		// And back to one: still the stream the page opened with.
		bridge.bootstrap.mockResolvedValue(payload());
		await act(async () => {
			await console_?.activateWorkspace(CWD);
		});
		await settle();
		expect(console_?.state.session?.sessionFile).toBe(SESSION);
		expect(bridge.subscribe).toHaveBeenCalledTimes(1);
	});
});
