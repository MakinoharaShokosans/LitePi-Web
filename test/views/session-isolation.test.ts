/**
 * @vitest-environment jsdom
 *
 * Whose frames may change this transcript.
 *
 * The bridge streams every session in every workspace through one subscription, so the console
 * has to decide, frame by frame, whether the event belongs to the conversation on screen. Three
 * rules, each of them a bug when it is wrong:
 *
 * - another session of the same workspace may only light that session's dot in the sidebar; its
 *   tokens must not land in the transcript a reader is looking at;
 * - another workspace is not the console's business at all;
 * - a repaint is asked for only when the session on screen actually went away, or when the link
 *   came back and the process behind it may have restarted.
 *
 * These are tested through the provider rather than the reducer, because they are decisions the
 * router makes about events it was handed — the reducer never sees a frame that should not have
 * arrived.
 */

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BootstrapPayload, BridgeEvent, PiEvent } from "../../web/src/api/types.ts";
import {
	ConsoleProvider,
	type ConsoleContextValue,
	type ConsoleState,
	useConsole,
} from "../../web/src/state/console-store.tsx";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const CWD = "/work";
const SESSION = "/sessions/s1.jsonl";
const OTHER_SESSION = "/sessions/s2.jsonl";
const OTHER_CWD = "/elsewhere";

const stats = {
	sessionId: "s1",
	userMessages: 1,
	assistantMessages: 1,
	toolCalls: 0,
	toolResults: 0,
	totalMessages: 2,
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
			messageCount: 2,
			pendingMessageCount: 0,
		},
		models: [],
		thinkingLevels: ["off"],
		commands: [],
		stats,
		messages: [
			{ role: "user", content: "第一问", timestamp: 1000 },
			{ role: "assistant", content: [{ type: "text", text: "第一答" }], timestamp: 1001 },
		],
		compactions: [],
		...overrides,
	};
}

/** The transport, replaced wholesale: these tests decide what the bridge answers. */
const bridge = vi.hoisted(() => ({
	mode: "bridge" as "bridge" | "demo",
	payload: null as unknown as BootstrapPayload,
	listeners: [] as Array<(event: PiEvent | BridgeEvent, workspace?: string, session?: string) => void>,
	link: null as ((up: boolean) => void) | null,
	bootstrap: vi.fn(),
	auth: vi.fn(async () => ({ required: false, authenticated: true })),
	setWorkspace: vi.fn(),
	setSession: vi.fn(),
	workspaces: vi.fn(async () => []),
	sessions: vi.fn(async () => []),
	preflight: vi.fn(async () => ({ checks: [], summary: { warn: 0, fixed: 0, checked: 0 }, durationMs: 0 })),
	subscribe: vi.fn(
		(
			onEvent: (event: PiEvent | BridgeEvent, workspace?: string, session?: string) => void,
			onLink?: (up: boolean) => void,
		) => {
			bridge.listeners.push(onEvent);
			bridge.link = onLink ?? null;
			return () => {
				bridge.listeners = bridge.listeners.filter((listener) => listener !== onEvent);
			};
		},
	),
}));

vi.mock("../../web/src/api/client.ts", () => ({ apiClient: bridge }));

interface Mounted {
	state: () => ConsoleState;
	emit: (event: PiEvent | BridgeEvent, workspace?: string, session?: string) => void;
	up: (isUp: boolean) => void;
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
		state: () => read().state,
		emit: (event, workspace = CWD, session = SESSION) => {
			for (const listener of bridge.listeners) listener(event, workspace, session);
		},
		up: (isUp) => bridge.link?.(isUp),
		frame,
		unmount: () => {
			act(() => root.unmount());
			painted = null;
		},
	};
	await frame();
	return mounted;
}

/** One assistant message of the conversation on screen, as the stream delivers it. */
const token = (text: string): PiEvent => ({
	type: "message_update",
	usage: { input: 0, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 1, cost: { total: 0 } },
	assistantMessageEvent: { type: "text_delta", contentIndex: 0, delta: text },
});

beforeEach(() => {
	bridge.mode = "bridge";
	bridge.payload = payload();
	bridge.bootstrap.mockReset();
	bridge.bootstrap.mockImplementation(async () => bridge.payload);
	bridge.workspaces.mockClear();
	bridge.sessions.mockClear();
	bridge.listeners = [];
	bridge.link = null;
});

afterEach(() => {
	mounted?.unmount();
	mounted = null;
});

describe("a frame from another session", () => {
	it("lights that session's dot and leaves this transcript alone", async () => {
		const console = await mount();
		const before = console.state().turns;

		console.emit({ type: "agent_start" }, CWD, OTHER_SESSION);
		await console.frame();

		expect(console.state().turns).toBe(before);
		expect(console.state().running).toBe(false);
		expect(console.state().sessions[OTHER_SESSION]?.state).toBe("running");
	});

	it("does not append its tokens to the turn on screen", async () => {
		const console = await mount();

		console.emit(token("别人的回答"), CWD, OTHER_SESSION);
		await console.frame();

		expect(JSON.stringify(console.state().turns)).not.toContain("别人的回答");
	});

	it("settles its own dot, not the console's run state", async () => {
		const console = await mount();

		console.emit({ type: "agent_start" }, CWD, OTHER_SESSION);
		console.emit({ type: "agent_settled", aborted: false }, CWD, OTHER_SESSION);
		await console.frame();

		expect(console.state().sessions[OTHER_SESSION]?.state).toBe("done");
		expect(console.state().running).toBe(false);
	});
});

describe("a frame from another workspace", () => {
	it("changes nothing, not even a dot", async () => {
		const console = await mount();
		const before = console.state();

		console.emit({ type: "agent_start" }, OTHER_CWD, OTHER_SESSION);
		console.emit(token("别处的回答"), OTHER_CWD, OTHER_SESSION);
		await console.frame();

		expect(console.state().turns).toBe(before.turns);
		expect(console.state().sessions).toEqual(before.sessions);
	});
});

describe("a frame from the session on screen", () => {
	it("opens a turn, because that is what the subscription is for", async () => {
		const console = await mount();

		console.emit({ type: "agent_start" });
		console.emit({ type: "message_start", message: { role: "user", content: "第二问", timestamp: 2000 } });
		await console.frame();

		expect(console.state().turns.at(-1)?.userPrompt).toBe("第二问");
		expect(console.state().running).toBe(true);
	});
});

describe("asking for a repaint", () => {
	it("repaints when the link comes back, because the process may have restarted", async () => {
		const console = await mount();
		bridge.bootstrap.mockClear();

		console.up(false);
		await console.frame();
		console.up(true);
		await console.frame();

		expect(bridge.bootstrap).toHaveBeenCalled();
	});

	it("does not repaint on a link that never went down", async () => {
		const console = await mount();
		bridge.bootstrap.mockClear();

		console.up(true);
		await console.frame();

		expect(bridge.bootstrap).not.toHaveBeenCalled();
	});
});
