/**
 * @vitest-environment jsdom
 *
 * The shell: which of the three pages is drawn, what the keyboard shortcuts do, and the two-step
 * Esc that stops a turn.
 *
 * Esc is the one control in the console that changes what the next Esc means, so it is worth a
 * test of its own: a first press that arms, a second that stops, a press that does nothing while
 * a dialog owns the keyboard, and a session switch that disarms it rather than leaving a hint
 * pointing at a turn that is no longer on screen.
 */

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BootstrapPayload, PiEvent } from "../../web/src/api/types.ts";
import { App } from "../../web/src/App.tsx";
import { stubLayoutApis } from "../dom-stubs.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
stubLayoutApis();

const CWD = "/work";
const SESSION = "/sessions/s1.jsonl";

const stats = {
	sessionId: "s1",
	userMessages: 0,
	assistantMessages: 0,
	toolCalls: 0,
	toolResults: 0,
	totalMessages: 0,
	tokens: { input: 0, cacheRead: 0, cacheWrite: 0, output: 0, total: 0 },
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
	auth: vi.fn(),
	bootstrap: vi.fn(),
	setWorkspace: vi.fn(),
	setSession: vi.fn(),
	abort: vi.fn(),
	prompt: vi.fn(),
	newSession: vi.fn(),
	compact: vi.fn(),
	files: vi.fn(),
	settings: vi.fn(),
	projectConfig: vi.fn(),
	skills: vi.fn(),
	providers: vi.fn(),
	workspaces: vi.fn(async () => []),
	sessions: vi.fn(async () => []),
	preflight: vi.fn(async () => ({ ok: true, ranAt: "", durationMs: 0, checks: [], changes: [], unmounted: [] })),
	liveState: vi.fn(),
	subscribe: vi.fn((_onEvent: (event: PiEvent, workspace?: string, session?: string) => void) => () => undefined),
}));

vi.mock("../../web/src/api/client.ts", () => ({ apiClient: bridge }));

let root: ReturnType<typeof createRoot> | null = null;
let container: HTMLDivElement | null = null;
let listeners: Array<(event: PiEvent, workspace?: string, session?: string) => void> = [];

async function mount(): Promise<void> {
	container = document.createElement("div");
	document.body.append(container);
	root = createRoot(container);
	await act(async () => {
		root?.render(createElement(App));
	});
}

async function settle(): Promise<void> {
	for (let round = 0; round < 2; round += 1) {
		await act(async () => {
			await new Promise<void>((resolve) => window.setTimeout(resolve, 20));
		});
	}
}

const body = (): string => document.body.textContent?.replace(/\s+/g, " ") ?? "";

async function key(name: string, options: { ctrlKey?: boolean; shiftKey?: boolean } = {}): Promise<void> {
	await act(async () => {
		window.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true, ...options }));
	});
	await settle();
}

async function frame(event: PiEvent): Promise<void> {
	if (listeners.length === 0) throw new Error("the console is not subscribed");
	await act(async () => {
		for (const listener of listeners) listener(event, CWD, SESSION);
	});
	await settle();
}

beforeEach(() => {
	vi.clearAllMocks();
	listeners = [];
	bridge.auth.mockResolvedValue({ required: false, authenticated: true });
	bridge.bootstrap.mockResolvedValue(payload());
	bridge.abort.mockResolvedValue(undefined);
	bridge.newSession.mockResolvedValue(payload());
	bridge.compact.mockResolvedValue(undefined);
	bridge.files.mockResolvedValue({ entries: [], root: CWD });
	bridge.settings.mockResolvedValue({
		scope: "agent",
		path: "",
		exists: false,
		values: {},
		unknownKeys: [],
		problems: [],
		fields: [],
		schemaUrl: "",
	});
	bridge.projectConfig.mockResolvedValue({
		cwd: CWD,
		trust: "undecided",
		trustFile: "",
		files: [],
		agentFiles: [],
		mcp: [],
		problems: [],
	});
	bridge.skills.mockResolvedValue({ skills: [], problems: [] });
	bridge.providers.mockResolvedValue({ providers: [], problems: [] });
	bridge.liveState.mockResolvedValue({ stats });
	bridge.subscribe.mockImplementation(
		(onEvent: (event: PiEvent, workspace?: string, session?: string) => void) => {
			listeners.push(onEvent);
			return () => {
				listeners = listeners.filter((listener) => listener !== onEvent);
			};
		},
	);
});

afterEach(() => {
	act(() => root?.unmount());
	root = null;
	container?.remove();
	container = null;
});

describe("which page is drawn", () => {
	it("waits behind the entrance until the bridge says whether it wants a password", async () => {
		bridge.auth.mockReturnValue(new Promise(() => undefined));
		await mount();

		// Nothing else is painted yet: a console drawn first would fire every call into a 401.
		expect(body()).not.toContain("输入任务");
		expect(document.querySelector("textarea")).toBeNull();
	});

	it("asks for the password when the bridge wants one", async () => {
		bridge.auth.mockResolvedValue({ required: true, authenticated: false });
		await mount();
		await settle();

		expect(body()).toContain("口令");
		expect(document.querySelector("input[type='password']")).not.toBeNull();
		// The console's own field is not there: there is nothing to type a prompt into yet.
		expect(document.querySelector("textarea")).toBeNull();
	});

	it("draws the console once the payload lands", async () => {
		await mount();
		await settle();

		expect(document.querySelector("textarea")).not.toBeNull();
		expect(body()).toContain("LitePi");
	});
});

describe("the keyboard", () => {
	it("toggles the rail with Ctrl+B", async () => {
		await mount();
		await settle();
		const rail = (): Element | null => document.querySelector("aside");
		// jsdom is 1024 wide, where the rail starts collapsed: one press only proves it expands.
		expect(rail()?.getAttribute("data-collapsed")).toBe("true");
		await key("b", { ctrlKey: true });
		expect(rail()?.getAttribute("data-collapsed")).toBe("false");

		await key("b", { ctrlKey: true });
		expect(rail()?.getAttribute("data-collapsed")).toBe("true");
	});

	it("opens the session monitor with Ctrl+I and closes it with the same key", async () => {
		await mount();
		await settle();
		// The drawer stays mounted so it can slide; `data-open` is what the eye and the keyboard see.
		const drawer = (): string | null =>
			document.querySelector("aside[class*='_drawer_']")?.getAttribute("data-open") ?? null;

		await key("i", { ctrlKey: true });
		expect(drawer()).toBe("true");

		await key("i", { ctrlKey: true });
		expect(drawer()).toBe("false");
	});

	it("opens settings with Ctrl+, and closes them again", async () => {
		await mount();
		await settle();
		await key(",", { ctrlKey: true });
		await vi.waitFor(async () => {
			await settle();
			expect(document.querySelector("[role='dialog']")).not.toBeNull();
		});

		await key(",", { ctrlKey: true });
		await settle();
		expect(document.querySelector("[role='dialog']")).toBeNull();
	});

	it("starts a session with Ctrl+N", async () => {
		// A conversation that has been used: there is something to leave behind.
		bridge.bootstrap.mockResolvedValue(
			payload({
				state: {
					sessionId: "s1",
					sessionFile: SESSION,
					thinkingLevel: "off",
					isStreaming: false,
					isCompacting: false,
					autoCompactionEnabled: true,
					messageCount: 4,
					pendingMessageCount: 0,
				},
				messages: [
					{ role: "user", content: "第一问", timestamp: 1 },
					{ role: "assistant", content: [{ type: "text", text: "答" }], timestamp: 2 },
				],
			}),
		);
		await mount();
		await settle();
		await key("n", { ctrlKey: true });

		expect(bridge.newSession).toHaveBeenCalled();
	});

	it("brings the rail back with Ctrl+K, so the search it opens has somewhere to sit", async () => {
		await mount();
		await settle();
		const rail = (): string | null => document.querySelector("aside")?.getAttribute("data-collapsed") ?? null;
		// jsdom is 1024 wide, where the rail starts collapsed.
		expect(rail()).toBe("true");

		await key("k", { ctrlKey: true });

		expect(rail()).toBe("false");
	});
});

describe("Esc", () => {
	it("does nothing while no turn is running", async () => {
		await mount();
		await settle();
		await key("Escape");

		expect(body()).not.toContain("再按一次");
		expect(bridge.abort).not.toHaveBeenCalled();
	});

	it("asks first and stops on the second press", async () => {
		await mount();
		await settle();
		await frame({ type: "agent_start" });

		await key("Escape");
		expect(body()).toContain("再按一次 Esc 中止");
		expect(bridge.abort).not.toHaveBeenCalled();

		await key("Escape");
		// Two presses: one that asks, one that means it. A single Esc that killed the turn was
		// the version where a stray keystroke lost an answer.
		expect(bridge.abort).toHaveBeenCalled();
		expect(body()).not.toContain("再按一次 Esc 中止");
	});

	it("forgets an armed press after two seconds", async () => {
		vi.useFakeTimers({ shouldAdvanceTime: true });
		try {
			await mount();
			await settle();
			await frame({ type: "agent_start" });
			await key("Escape");
			expect(body()).toContain("再按一次 Esc 中止");

			await act(async () => {
				vi.advanceTimersByTime(2100);
			});

			// A hint that stays armed is a stop button waiting under the next stray keystroke.
			expect(body()).not.toContain("再按一次 Esc 中止");
			expect(bridge.abort).not.toHaveBeenCalled();
		} finally {
			vi.useRealTimers();
		}
	});

	it("stays out of the way while an extension is waiting for an answer", async () => {
		await mount();
		await settle();
		await frame({ type: "agent_start" });
		await frame({
			type: "extension_ui_request",
			method: "confirm",
			id: "ext1",
			title: "继续吗",
			message: "pi 想确认一件事",
		} as PiEvent);

		await key("Escape");

		// The question owns the screen; arming a stop behind it would be a hint nobody can read.
		expect(body()).not.toContain("再按一次 Esc 中止");
		expect(bridge.abort).not.toHaveBeenCalled();
	});

	it("leaves Esc to a dialog that is open", async () => {
		await mount();
		await settle();
		await frame({ type: "agent_start" });
		await key(",", { ctrlKey: true });
		await vi.waitFor(async () => {
			await settle();
			expect(document.querySelector("[role='dialog']")).not.toBeNull();
		});

		await key("Escape");
		await key("Escape");

		// The dialog's own Esc closes it; the shell must not also stop the turn behind it.
		expect(bridge.abort).not.toHaveBeenCalled();
	});
});
