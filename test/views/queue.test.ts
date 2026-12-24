/**
 * @vitest-environment jsdom
 *
 * What a send became (#9) and where a prompt goes while a turn runs (#11).
 *
 * A send is not a run: it is `pending` until pi starts the turn, an answer that never
 * comes restores the text and says so in the transcript, and a prompt typed while a turn
 * runs waits in a per-session queue that survives a refresh — instead of being handed to
 * pi and becoming unmanageable.
 */

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BootstrapPayload, PiEvent, SessionStats } from "../../web/src/api/types.ts";
import {
	ConsoleProvider,
	type ConsoleContextValue,
	type ConsoleState,
	useConsole,
} from "../../web/src/state/console-store.tsx";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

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

const SESSION = "/sessions/s1.jsonl";
const CWD = "/work";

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

/** The transport, replaced wholesale: these tests decide what the bridge answers. */
const bridge = vi.hoisted(() => ({
	mode: "bridge" as "bridge" | "demo",
	payload: null as unknown as BootstrapPayload,
	listeners: [] as Array<(event: PiEvent, workspace?: string, session?: string) => void>,
	prompt: vi.fn<(text: string, options?: unknown) => Promise<void>>(async () => undefined),
	newSession: vi.fn(),
	openSession: vi.fn(async () => payload({ process: "running" })),
	deleteSession: vi.fn(async () => []),
	abort: vi.fn(async () => undefined),
	reset: vi.fn(),
	bootstrap: vi.fn(),
	auth: vi.fn(async () => ({ required: false, authenticated: true })),
	setWorkspace: vi.fn(),
	setSession: vi.fn(),
	subscribe: vi.fn((onEvent: (event: PiEvent, workspace?: string, session?: string) => void) => {
		bridge.listeners.push(onEvent);
		return () => {
			bridge.listeners = bridge.listeners.filter((listener) => listener !== onEvent);
		};
	}),
	sessions: vi.fn(async () => []),
	liveState: vi.fn(async () => ({ state: payload().state, stats })),
	reloadModels: vi.fn(),
	/** The startup check paints a strip, not a session: these tests run it clean. */
	preflight: vi.fn(async () => ({
		ok: true,
		ranAt: new Date().toISOString(),
		durationMs: 0,
		checks: [],
		changes: [],
		unmounted: [],
	})),
}));

vi.mock("../../web/src/api/client.ts", () => ({ apiClient: bridge }));

interface Mounted {
	/** The console's state and its commands, as a panel sees them. */
	console: () => ConsoleContextValue;
	state: () => ConsoleState;
	/** One frame of the bridge's stream, delivered to the provider. */
	emit: (event: PiEvent) => void;
	/** Waits for the batched frame to be applied. */
	frame: () => Promise<void>;
	unmount: () => void;
}

let mounted: Mounted | null = null;

let painted: ConsoleContextValue | null = null;

async function mount(): Promise<Mounted> {
	function Probe() {
		painted = useConsole();
		return null;
	}
	const root = createRoot(document.createElement("div"));
	await act(async () => {
		root.render(createElement(ConsoleProvider, null, createElement(Probe)));
	});
	if (painted === null) throw new Error("the provider did not paint");
	const read = (): ConsoleContextValue => {
		if (painted === null) throw new Error("the provider unmounted");
		return painted;
	};
	const frame = async (): Promise<void> => {
		await act(async () => {
			await new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()));
		});
	};
	mounted = {
		console: read,
		state: () => read().state,
		emit: (event) => {
			for (const listener of bridge.listeners) listener(event, CWD, SESSION);
		},
		frame,
		unmount: () => {
			act(() => root.unmount());
			painted = null;
		},
	};
	return mounted;
}

/** A turn is running: pi started it, and the composer has to wait for it. */
async function running(): Promise<Mounted> {
	const console = await mount();
	await act(async () => {
		console.emit({ type: "agent_start" });
	});
	await console.frame();
	expect(console.state().running).toBe(true);
	return console;
}

function queued(sessionFile = SESSION): unknown {
	return globalThis.localStorage.getItem(`litepi:queue:${sessionFile}`);
}

beforeEach(() => {
	bridge.mode = "bridge";
	bridge.payload = payload();
	bridge.bootstrap.mockImplementation(async () => bridge.payload);
	bridge.prompt.mockClear();
	bridge.prompt.mockImplementation(async () => undefined);
	bridge.newSession.mockReset();
	bridge.deleteSession.mockReset();
	bridge.reloadModels.mockReset();
	bridge.listeners = [];
	globalThis.localStorage.clear();
});

afterEach(() => {
	mounted?.unmount();
	mounted = null;
	vi.useRealTimers();
});

describe("what a send became (#9)", () => {
	it("stays pending until pi starts the turn, and never says running on its own", async () => {
		const console = await mount();
		await act(async () => {
			await console.console().sendPrompt("hello");
		});
		expect(bridge.prompt).toHaveBeenCalledTimes(1);
		expect(console.state().pending).toBe(true);
		expect(console.state().running).toBe(false);

		await act(async () => {
			console.emit({ type: "agent_start" });
		});
		await console.frame();
		expect(console.state().pending).toBe(false);
		expect(console.state().running).toBe(true);
	});

	it("goes back to idle with the text restored and a card when the request fails", async () => {
		bridge.prompt.mockRejectedValue(new Error("HTTP 502 on /api/prompt"));
		const console = await mount();
		await act(async () => {
			await console.console().sendPrompt("写一个脚本");
		});

		const state = console.state();
		expect(state.pending).toBe(false);
		expect(state.running).toBe(false);
		// A prompt that never left is not lost.
		expect(state.draft).toBe("写一个脚本");
		const turn = state.turns.at(-1);
		expect(turn).toMatchObject({ userPrompt: "写一个脚本", status: "error" });
		expect(turn?.entries.at(-1)).toMatchObject({
			kind: "error",
			error: { title: "消息未送达", kind: "request", retryable: true },
		});
	});

	it("calls a send nobody answered after three seconds undelivered", async () => {
		vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
		// The request never comes back: no answer, and no `agent_start` either.
		bridge.prompt.mockImplementation(() => new Promise<void>(() => undefined));
		const console = await mount();
		await act(async () => {
			void console.console().sendPrompt("还在吗");
		});
		expect(console.state().pending).toBe(true);

		await act(async () => {
			vi.advanceTimersByTime(3000);
		});
		const state = console.state();
		expect(state.pending).toBe(false);
		expect(state.running).toBe(false);
		expect(state.draft).toBe("还在吗");
		expect(state.turns.at(-1)?.entries.at(-1)).toMatchObject({
			kind: "error",
			error: { title: "消息未送达", kind: "request" },
		});
	});

	it("stops being pending when the request was accepted, even without a turn", async () => {
		// A steer, or a prompt pi simply queued, starts no turn of its own: silence after an
		// accepted request means delivered, not lost.
		vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
		const console = await mount();
		await act(async () => {
			await console.console().sendPrompt("queued on pi's side");
		});
		expect(console.state().pending).toBe(true);

		await act(async () => {
			vi.advanceTimersByTime(3000);
		});
		expect(console.state().pending).toBe(false);
		expect(console.state().turns).toEqual([]);
		expect(console.state().draft).toBe("");
	});

	it("keeps the pending state when the request fails only in the transcript", async () => {
		// The text is worth one card, not two: the composer's draft is the retry.
		bridge.prompt.mockRejectedValue("bridge is not running");
		const console = await mount();
		await act(async () => {
			await console.console().sendPrompt("/compact now");
		});
		const state = console.state();
		expect(state.turns).toHaveLength(1);
		expect(state.turns[0]?.status).toBe("error");
		expect(state.turns[0]?.entries.at(-1)).toMatchObject({ kind: "error" });
	});

	it("hands a demo-transport send to the scripted turn instead of refusing it", async () => {
		// The public demo is a build of this console over a fixture transport: a field that
		// refuses every send teaches nothing, so the send goes out and the answer says what
		// it is. What must not happen is the console claiming a bridge it does not have.
		bridge.mode = "demo";
		bridge.payload = payload({ process: "stopped" });
		const console = await mount();
		expect(console.state().connection).toBe("demo");

		await act(async () => {
			await console.console().sendPrompt("hello");
		});
		expect(bridge.prompt).toHaveBeenCalledWith("hello", expect.anything());
	});
});

describe("a prompt sent while a turn runs (#11)", () => {
	it("waits in the local queue instead of going to pi", async () => {
		const console = await running();
		bridge.prompt.mockClear();
		await act(async () => {
			await console.console().sendPrompt("later please");
		});

		expect(bridge.prompt).not.toHaveBeenCalled();
		expect(console.state().localQueue).toMatchObject([{ text: "later please", mode: "followUp" }]);
		// The composer is cleared as if it had been sent.
		expect(console.state().draft).toBe("");
	});

	it("is written to storage under the session it belongs to", async () => {
		const console = await running();
		await act(async () => {
			await console.console().sendPrompt("later please");
		});
		expect(JSON.parse(String(queued()))).toMatchObject([{ text: "later please", mode: "followUp" }]);
	});

	it("steers into the running turn at once, with no queue entry", async () => {
		const console = await running();
		bridge.prompt.mockClear();
		await act(async () => {
			await console.console().sendPrompt("stop, do this instead", { behavior: "steer" });
		});

		expect(bridge.prompt).toHaveBeenCalledTimes(1);
		expect(bridge.prompt.mock.calls[0]?.[1]).toMatchObject({ behavior: "steer" });
		expect(console.state().localQueue).toEqual([]);
	});

	it("preserves images when a follow-up waits for the running turn", async () => {
		const console = await running();
		const image = { data: "AAAA", mimeType: "image/png", name: "queued.png" };
		await act(async () => {
			await console.console().sendPrompt("看图", { images: [image] });
		});
		expect(console.state().localQueue[0]).toMatchObject({ text: "看图", images: [image] });
		bridge.prompt.mockClear();
		await act(async () => {
			console.emit({ type: "agent_settled", aborted: false });
		});
		await console.frame();
		expect(bridge.prompt).toHaveBeenCalledWith("看图", { images: [image] });
	});

	it("is sent, in order, as each turn ends", async () => {
		const console = await running();
		await act(async () => {
			await console.console().sendPrompt("first");
			await console.console().sendPrompt("second");
		});
		expect(console.state().localQueue).toHaveLength(2);
		bridge.prompt.mockClear();

		// The turn ends: the first prompt goes out, the second keeps waiting.
		await act(async () => {
			console.emit({ type: "agent_settled", aborted: false });
		});
		await console.frame();
		expect(bridge.prompt.mock.calls.map((call) => call[0])).toEqual(["first"]);
		expect(console.state().localQueue.map((item) => item.text)).toEqual(["second"]);
		expect(JSON.parse(String(queued()))).toMatchObject([{ text: "second" }]);

		// That send opened the next turn; its settle releases the last one.
		await act(async () => {
			console.emit({ type: "agent_start" });
			console.emit({ type: "agent_settled", aborted: false });
		});
		await console.frame();
		expect(bridge.prompt.mock.calls.map((call) => call[0])).toEqual(["first", "second"]);
		expect(console.state().localQueue).toEqual([]);
		expect(queued()).toBeNull();
	});

	it("sends one prompt when the same settled frame arrives twice", async () => {
		const console = await running();
		await act(async () => {
			await console.console().sendPrompt("first");
			await console.console().sendPrompt("second");
		});
		bridge.prompt.mockClear();

		await act(async () => {
			console.emit({ type: "agent_settled", aborted: false });
			console.emit({ type: "agent_settled", aborted: false });
		});
		await console.frame();
		expect(bridge.prompt).toHaveBeenCalledTimes(1);
		expect(console.state().localQueue.map((item) => item.text)).toEqual(["second"]);
	});

	it("does not flush while the turn it waited for is still running", async () => {
		const console = await running();
		await act(async () => {
			await console.console().sendPrompt("later");
		});
		bridge.prompt.mockClear();
		await act(async () => {
			await console.console().queueFlush();
		});
		expect(bridge.prompt).not.toHaveBeenCalled();
		expect(console.state().localQueue).toHaveLength(1);
	});
});

describe("the queue across a refresh (#11)", () => {
	it("comes back with the session it was typed in", async () => {
		const first = await running();
		await act(async () => {
			await first.console().sendPrompt("still waiting");
		});
		first.unmount();
		bridge.listeners = [];

		// A new page: the same session, the queue still in storage.
		const second = await mount();
		expect(second.state().localQueue).toMatchObject([{ text: "still waiting", mode: "followUp" }]);
	});

	it("drops an entry that was sent, so a reload does not send it twice", async () => {
		const console = await running();
		await act(async () => {
			await console.console().sendPrompt("once");
		});
		expect(JSON.parse(String(queued()))).toHaveLength(1);

		await act(async () => {
			console.emit({ type: "agent_settled", aborted: false });
		});
		await console.frame();
		expect(console.state().localQueue).toEqual([]);
		expect(queued()).toBeNull();
	});

	it("keeps a queue of another session out of the way", async () => {
		globalThis.localStorage.setItem(
			"litepi:queue:/sessions/other.jsonl",
			JSON.stringify([{ id: "q1", text: "not mine", mode: "followUp", at: 1 }]),
		);
		const console = await mount();
		expect(console.state().localQueue).toEqual([]);
		// Reading one session's queue never rewrites another's.
		expect(queued("/sessions/other.jsonl")).not.toBeNull();
	});
});

describe("the link a send depends on (#9, #25)", () => {
	it("keeps the turn running when the abort never reached pi", async () => {
		const console = await running();
		bridge.abort.mockRejectedValueOnce(new Error("HTTP 502 on /api/abort"));
		await act(async () => {
			await console.console().abortRun();
		});

		// The bridge never took the abort, so the turn may well still be running.
		expect(console.state().running).toBe(true);
		expect(console.state().stopFeedback).toContain("中止请求未送达");
	});

	it("clears the run only when the bridge took the abort", async () => {
		const console = await running();
		await act(async () => {
			await console.console().abortRun();
		});
		expect(console.state().running).toBe(false);
	});

	it("probes for a bridge on its own, and stops once one answers", async () => {
		vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
		bridge.mode = "demo";
		bridge.payload = payload({ process: "stopped" });
		const console = await mount();
		expect(console.state().connection).toBe("demo");
		const before = bridge.bootstrap.mock.calls.length;

		// The bridge comes up while the tab sits in the demo: the next probe finds it.
		bridge.mode = "bridge";
		await act(async () => {
			vi.advanceTimersByTime(5000);
			await Promise.resolve();
		});
		await act(async () => {
			await Promise.resolve();
		});

		expect(bridge.bootstrap.mock.calls.length).toBeGreaterThan(before);
		expect(console.state().connection).toBe("bridge");
		expect(console.state().stopFeedback).toContain("已连接 bridge");
	});

	it("does not poll while the bridge is up", async () => {
		vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
		await mount();
		const before = bridge.bootstrap.mock.calls.length;
		await act(async () => {
			vi.advanceTimersByTime(60_000);
		});
		expect(bridge.bootstrap.mock.calls.length).toBe(before);
	});
});

/**
 * #8, corrected: a new conversation is a click, not a first message.
 *
 * The model and reasoning menus are calls into a session's process. A draft with no
 * process therefore left the operator unable to pick a model until a turn had already
 * been spent, so the click itself starts pi — and asking twice does not stack a second
 * empty process and a second empty file.
 */
describe("a new session starts with the click (#8)", () => {
	it("starts a process instead of waiting for a first message", async () => {
		bridge.payload = payload({
			state: { ...payload().state!, messageCount: 2 },
		});
		const console = await mount();
		bridge.newSession.mockImplementation(async () => payload());

		await act(async () => {
			await console.console().newSession();
		});

		expect(bridge.newSession).toHaveBeenCalledTimes(1);
		expect(console.state().process).toBe("running");
		expect(console.state().session?.messageCount).toBe(0);
	});

	it("reuses the empty session on screen instead of spawning a second one", async () => {
		const console = await mount();
		expect(console.state().session?.messageCount).toBe(0);

		await act(async () => {
			await console.console().newSession();
		});

		expect(bridge.newSession).not.toHaveBeenCalled();
		expect(console.state().session?.sessionFile).toBe(SESSION);
	});
});

/**
 * A session nobody spoke in is a click away from being gone.
 *
 * The click that starts a conversation also starts its process, so a draft left behind is
 * a real file and a real process. Leaving it for another conversation is what disposes of
 * it — unless pi is working on it, which the message count alone cannot say.
 */
describe("leaving an empty session (#8)", () => {
	const OTHER = "/sessions/s2.jsonl";

	it("keeps the empty conversation while its process is running", async () => {
		const console = await mount();

		await act(async () => {
			await console.console().openSession(CWD, OTHER);
		});

		expect(bridge.deleteSession).not.toHaveBeenCalled();
	});

	it("leaves a conversation with messages alone", async () => {
		bridge.payload = payload({ state: { ...payload().state!, messageCount: 2 } });
		const console = await mount();

		await act(async () => {
			await console.console().openSession(CWD, OTHER);
		});

		expect(bridge.deleteSession).not.toHaveBeenCalled();
	});

	it("leaves a session alone while a turn owns it", async () => {
		const console = await mount();
		await act(async () => {
			console.emit({ type: "agent_start" });
		});
		await console.frame();
		expect(console.state().running).toBe(true);

		await act(async () => {
			await console.console().openSession(CWD, OTHER);
		});

		expect(bridge.deleteSession).not.toHaveBeenCalled();
	});
});
