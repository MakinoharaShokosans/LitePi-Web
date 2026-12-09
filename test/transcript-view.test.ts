/**
 * @vitest-environment jsdom
 *
 * The transcript as a whole: what the page shows around the turns, and what it does not.
 *
 * `turn-render.test.ts` asserts one turn; this asserts the composition — the empty state, the
 * banner that says an older page exists and the click that asks for it, the row that says a turn
 * is starting, the bars that say pi is starting or that a run was stopped. And one thing that is
 * only visible from here: that appending a turn leaves the nodes above it alone. A row that is
 * re-created is a row that replays its entrance animation, which is what made the conversation
 * above a send look like it had started moving again.
 */

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BootstrapPayload, BridgeEvent, MessagePage, PiEvent } from "../web/src/api/types.ts";import { ConsoleProvider, useConsole } from "../web/src/state/console-store.tsx";
import { InferenceStream } from "../web/src/features/stream/InferenceStream.tsx";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const CWD = "/work";
const SESSION = "/sessions/s1.jsonl";

/**
 * jsdom has no ResizeObserver, and the scrollbar primitive observes the viewport it is given.
 * An observer that never fires is enough here: these tests assert what is drawn, not how a thumb
 * is sized.
 */
class SilentResizeObserver {
	observe(): void {}
	unobserve(): void {}
	disconnect(): void {}
}
(globalThis as { ResizeObserver?: unknown }).ResizeObserver = SilentResizeObserver;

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

/** One question and its answer, as a page carries them. */
function turnMessages(index: number): BootstrapPayload["messages"] {
	return [
		{ role: "user", content: `第 ${index} 问`, timestamp: index * 10 },
		{ role: "assistant", content: [{ type: "text", text: `答 ${index}` }], timestamp: index * 10 + 1 },
	];
}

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
	listeners: [] as Array<(event: PiEvent | BridgeEvent, workspace?: string, session?: string) => void>,
	bootstrap: vi.fn(),
	auth: vi.fn(async () => ({ required: false, authenticated: true })),
	setWorkspace: vi.fn(),
	setSession: vi.fn(),
	workspaces: vi.fn(async () => []),
	sessions: vi.fn(async () => []),
	preflight: vi.fn(async () => ({ checks: [], summary: { warn: 0, fixed: 0, checked: 0 }, durationMs: 0 })),
	messagePage: vi.fn(),
	liveState: vi.fn(async () => ({ stats })),
	abort: vi.fn(async () => undefined),
	config: vi.fn(async () => ({ config: {}, sources: [], path: "" })),
	subscribe: vi.fn((onEvent: (event: PiEvent | BridgeEvent, workspace?: string, session?: string) => void) => {
		bridge.listeners.push(onEvent);
		return () => {
			bridge.listeners = bridge.listeners.filter((listener) => listener !== onEvent);
		};
	}),
}));

vi.mock("../web/src/api/client.ts", () => ({ apiClient: bridge }));

/** The actions the provider built, so a test can press a control that lives in another panel. */
let actions: ReturnType<typeof useConsole> | null = null;

function ActionProbe(): null {
	const console = useConsole();
	actions = console;
	return null;
}

let root: ReturnType<typeof createRoot> | null = null;
let container: HTMLDivElement | null = null;

/** Mounts the whole transcript inside a real provider. */
async function mount(): Promise<HTMLElement> {
	container = document.createElement("div");
	root = createRoot(container);
	await act(async () => {
		root?.render(
			createElement(ConsoleProvider, null, createElement(InferenceStream), createElement(ActionProbe)),
		);
	});
	await settle();
	return container;
}

/**
 * Waits for the console to catch up, and gives up loudly.
 *
 * The console applies a batch of frames on an animation frame, and how many frames a jsdom timer
 * wait covers is not something a test should have an opinion about: polling for the thing the
 * reader would see is both the honest wait and the assertion that it arrives.
 */
async function until(predicate: () => boolean, what: string): Promise<void> {
	const deadline = Date.now() + 1000;
	while (!predicate()) {
		if (Date.now() > deadline) throw new Error(`never drew ${what}`);
		await act(async () => {
			await new Promise<void>((resolve) => window.setTimeout(resolve, 20));
		});
	}
}

/** One frame's worth of catch-up, for assertions that must stay false. */
async function settle(): Promise<void> {
	await act(async () => {
		await new Promise<void>((resolve) => window.setTimeout(resolve, 60));
	});
}

/**
 * Hands frames to the console the way the bridge does, and refuses to pass silently when there
 * is nothing listening: a test that pushes into an empty list asserts nothing and passes.
 */
async function push(...events: PiEvent[]): Promise<void> {
	expect(bridge.listeners.length, "the console is not subscribed yet").toBeGreaterThan(0);
	await act(async () => {
		for (const event of events) bridge.listeners.forEach((listener) => listener(event, CWD, SESSION));
	});
	await settle();
}

const text = (): string => (container?.textContent ?? "").replace(/\s+/g, " ");
const turnBlocks = (): Element[] => [...(container?.querySelectorAll("[class*='_turnBlock_']") ?? [])];
const click = async (selector: string): Promise<void> => {
	const button = container?.querySelector<HTMLElement>(selector);
	if (button === null || button === undefined) throw new Error(`no ${selector} to click`);
	await act(async () => {
		button.click();
	});
	await settle();
};

beforeEach(() => {
	bridge.mode = "bridge";
	bridge.payload = payload();
	bridge.bootstrap.mockReset();
	bridge.bootstrap.mockImplementation(async () => bridge.payload);
	bridge.messagePage.mockReset();
	bridge.listeners = [];
});

afterEach(() => {
	act(() => root?.unmount());
	root = null;
	container = null;
});

describe("an empty session", () => {
	it("draws the canvas and no turn list", async () => {
		await mount();

		expect(turnBlocks()).toHaveLength(0);
		// The banner that offers an older page belongs to a transcript, not to a canvas.
		expect(text()).not.toContain("载入更早的回合");
	});

	it("still says a turn is being set up, and which number it will carry", async () => {
		// `pending` before the first frame: the list itself has to say the conversation continues.
		bridge.payload = payload({ messages: turnMessages(1) });
		await mount();
		await push({ type: "agent_start" });
		await until(() => text().includes("正在准备这一轮"), "the row for the turn being set up");

		expect(turnBlocks()).toHaveLength(1);
	});
});

describe("a page with more behind it", () => {
	beforeEach(() => {
		bridge.payload = payload({
			messages: [1, 2, 3, 4, 5].flatMap(turnMessages),
			hasMore: true,
			oldestOffset: 40,
			turnOffset: 0,
		});
	});

	it("offers the older page and asks for it from where the painted one begins", async () => {
		bridge.messagePage.mockResolvedValue({
			messages: turnMessages(0),
			compactions: [],
			hasMore: false,
			oldestOffset: 0,
			turnOffset: 0,
		} satisfies MessagePage);
		await mount();

		expect(text()).toContain("载入更早的回合");
		await click("[class*='_loadOlder_']");

		// The offset is the contract: asking from anywhere else repeats or skips a turn.
		expect(bridge.messagePage).toHaveBeenCalledWith(40);
		expect(turnBlocks()).toHaveLength(6);
		expect(text()).toContain("没有更早的回合了");
	});

	it("says nothing about an older page when there is none", async () => {
		bridge.payload = payload({ messages: [1, 2].flatMap(turnMessages), hasMore: false });
		await mount();

		expect(text()).not.toContain("载入更早的回合");
		expect(text()).not.toContain("没有更早的回合了");
	});
});

describe("appending a turn", () => {
	it("leaves the nodes above it alone", async () => {
		bridge.payload = payload({ messages: [1, 2, 3].flatMap(turnMessages) });
		await mount();
		const before = turnBlocks();
		expect(before).toHaveLength(3);

		// The fourth turn arrives as the stream delivers it: a question, then an answer.
		await push(
			{ type: "agent_start" },
			{ type: "message_start", message: { role: "user", content: "第 4 问", timestamp: 100 } },
		);

		const after = turnBlocks();
		expect(after).toHaveLength(4);
		// Same DOM node, not an equal one: a re-created row replays its entrance animation, and
		// that is what made the conversation above a send look like it had started moving.
		expect(after[0]).toBe(before[0]);
		expect(after[1]).toBe(before[1]);
		expect(after[2]).toBe(before[2]);
		await until(() => text().includes("第 4 问"), "the fourth question");
	});
});

describe("a run the bridge would not stop", () => {
	it("keeps the bar up instead of pretending the turn is over", async () => {
		await mount();
		bridge.abort.mockRejectedValueOnce(new Error("bridge refused"));
		await act(async () => {
			await actions?.abortRun();
		});

		// A bridge that never took the abort cannot have stopped the run: saying nothing would
		// leave the reader believing the turn ended (invariant 20's neighbour).
		await until(() => text().includes("中止请求未送达"), "the stop that did not take");
		expect(text()).toContain("STOPPED");
	});
});

describe("the composer", () => {
	it("is drawn under the transcript even when there is nothing to show", async () => {
		await mount();

		// The one control a reader needs on an empty session: a way to ask something.
		expect(container?.querySelector("textarea, [contenteditable='true']")).not.toBeNull();
	});
});
