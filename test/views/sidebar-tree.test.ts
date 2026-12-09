/**
 * @vitest-environment jsdom
 *
 * The rail as a reader clicks it: one row per directory, the row that is being read marked,
 * the sessions under it, and a click that paints the file before it starts a process.
 *
 * The selection rules have their own test; this one is about the wiring — that a row is drawn
 * for what the bridge reported, and that clicking it reaches the bridge in the order the
 * console promises (read the file first, start pi second).
 */

import { act, createElement, createRef } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BootstrapPayload, ProjectSessions, SessionSummary, WorkspaceInfo } from "../../web/src/api/types.ts";
import { ConsoleProvider, useConsole } from "../../web/src/state/console-store.tsx";
import { WorkspaceSidebar } from "../../web/src/features/sidebar/WorkspaceSidebar.tsx";
import { stubLayoutApis } from "../dom-stubs.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
stubLayoutApis();

const CWD = "/work/alpha";
const SESSION = "/sessions/alpha.jsonl";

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

const session = (path: string, preview: string, name?: string): SessionSummary => ({
	path,
	id: path,
	cwd: CWD,
	...(name === undefined ? {} : { name }),
	preview,
	messageCount: 3,
	updatedAt: "2026-01-01T00:00:00.000Z",
});

const project = (cwd: string, name: string, sessions: SessionSummary[] = []): ProjectSessions => ({
	cwd,
	name,
	exists: true,
	sessions,
});

const workspace = (cwd: string, name: string, running: boolean): WorkspaceInfo => ({
	cwd,
	name,
	busy: false,
	running,
	sessions: [],
});

/** The session state a paint carries: the one thing opening a session changes. */
function sessionState(path: string) {
	return {
		sessionId: path,
		sessionFile: path,
		thinkingLevel: "off" as const,
		isStreaming: false,
		isCompacting: false,
		autoCompactionEnabled: true,
		messageCount: 3,
		pendingMessageCount: 0,
	};
}

function payload(overrides: Partial<BootstrapPayload> = {}): BootstrapPayload {
	return {
		project: { cwd: CWD, name: "alpha" },
		workspaces: [workspace(CWD, "alpha", true)],
		projects: [project(CWD, "alpha", [session(SESSION, "第一问"), session("/sessions/alpha2.jsonl", "第二问")])],
		process: "running",
		state: sessionState(SESSION),
		models: [],
		thinkingLevels: ["off"],
		commands: [],
		stats,
		messages: [],
		compactions: [],
		...overrides,
	};
}

/** Every call the sidebar makes, in the order it made them. */
const calls: string[] = [];

const bridge = vi.hoisted(() => ({
	mode: "bridge" as "bridge" | "demo",
	auth: vi.fn(async () => ({ required: false, authenticated: true })),
	bootstrap: vi.fn(),
	setWorkspace: vi.fn(),
	setSession: vi.fn(),
	openSession: vi.fn(),
	workspaces: vi.fn(async () => []),
	sessions: vi.fn(async () => []),
	preflight: vi.fn(async () => ({ checks: [], summary: { warn: 0, fixed: 0, checked: 0 }, durationMs: 0 })),
	liveState: vi.fn(),
	subscribe: vi.fn(() => () => undefined),
}));

vi.mock("../../web/src/api/client.ts", () => ({ apiClient: bridge }));

let root: ReturnType<typeof createRoot> | null = null;
let container: HTMLDivElement | null = null;
let console_: ReturnType<typeof useConsole> | null = null;

function Probe(): null {
	console_ = useConsole();
	return null;
}

/** What the bridge would answer now: the paint returns it, and opening a session moves it. */
let current: BootstrapPayload = payload();

async function mount(initial: BootstrapPayload = payload()): Promise<void> {
	current = initial;
	container = document.createElement("div");
	root = createRoot(container);
	const searchInputRef = createRef<HTMLInputElement>();
	await act(async () => {
		root?.render(
			createElement(
				ConsoleProvider,
				null,
				createElement(WorkspaceSidebar, { searchInputRef }),
				createElement(Probe),
			),
		);
	});
	await settle();
}

async function settle(): Promise<void> {
	for (let round = 0; round < 2; round += 1) {
		await act(async () => {
			await new Promise<void>((resolve) => window.setTimeout(resolve, 20));
		});
	}
}

/** jsdom's window is 1024 wide, so the rail arrives collapsed; most of these tests want it open. */
async function expand(): Promise<void> {
	await act(async () => {
		console_?.setSidebarCollapsed(false);
	});
	await settle();
}

const text = (): string => (container?.textContent ?? "").replace(/\s+/g, " ");
const rows = (selector: string): HTMLElement[] => [...(container?.querySelectorAll<HTMLElement>(selector) ?? [])];

async function click(target: HTMLElement | undefined): Promise<void> {
	if (target === undefined) throw new Error("nothing to click");
	await act(async () => {
		target.click();
	});
	await settle();
}

beforeEach(() => {
	calls.length = 0;
	bridge.setWorkspace.mockImplementation((cwd: string) => calls.push(`workspace:${cwd}`));
	bridge.setSession.mockImplementation((path: string) => calls.push(`session:${path}`));
	bridge.bootstrap.mockImplementation(async () => {
		calls.push("bootstrap");
		return current;
	});
	bridge.openSession.mockImplementation(async (cwd: string, path: string) => {
		calls.push(`open:${cwd}:${path}`);
		// Opening a session is what makes it the painted one; the bridge answers with it.
		current = payload({ state: sessionState(path) });
		return current;
	});
	bridge.liveState.mockResolvedValue({ stats });
});

afterEach(() => {
	act(() => root?.unmount());
	root = null;
	container = null;
	console_ = null;
});

describe("the rows", () => {
	it("lists a directory once even when the bridge reports it as a project and a workspace", async () => {
		await mount();
		await expand();

		// The same directory reaches the rail by two routes: its scanned sessions and its live
		// process. Two rows for one directory is a rail that lies about how many projects exist.
		expect(rows("[class*='_wsName_']").map((row) => row.textContent)).toEqual(["alpha"]);
	});

	it("marks the row that is being read", async () => {
		await mount();
		await expand();
		const active = rows("[class*='_wsRow_']").filter((row) => row.dataset.active === "true");

		expect(active).toHaveLength(1);
		expect(active[0]?.textContent).toContain("alpha");
	});

	it("says a workspace with no process is not started", async () => {
		await mount(
			payload({
				workspaces: [workspace("/work/beta", "beta", false)],
				projects: [project("/work/beta", "beta", [session("/sessions/beta.jsonl", "另一个")])],
			}),
		);
		await expand();

		// The honest state on arrival: a remembered directory is not a running one.
		expect(text()).toContain("未启动");
	});

	it("lists the sessions under the project that holds them", async () => {
		await mount();
		await expand();

		expect(text()).toContain("第一问");
		expect(text()).toContain("第二问");
	});
});

describe("collapsing a project", () => {
	it("hides its sessions and shows them again", async () => {
		await mount();
		await expand();
		const chevron = container?.querySelector<HTMLElement>("[class*='_wsChevronBtn_']");
		await click(chevron ?? undefined);
		expect(text()).not.toContain("第一问");

		await click(container?.querySelector<HTMLElement>("[class*='_wsChevronBtn_']") ?? undefined);
		expect(text()).toContain("第一问");
	});
});

describe("opening a session", () => {
	it("paints the file before it starts a process", async () => {
		await mount();
		await expand();
		calls.length = 0;
		const row = rows("[class*='_sessionMain_']").find((element) => element.textContent?.includes("第二问"));
		await click(row);

		// The order is the promise: the record on disk is what the click can show at once, and
		// starting pi is the slow half. Reversing them puts a cold start in front of the paint.
		// The transport is told which session it is painting, then asked to read it, then asked
		// to start it; anything after that is the sync that follows the paint.
		expect(calls.slice(0, 4)).toEqual([
			`workspace:${CWD}`,
			"session:/sessions/alpha2.jsonl",
			"bootstrap",
			`open:${CWD}:/sessions/alpha2.jsonl`,
		]);
	});

	it("marks the session it switched to, not the one it left", async () => {
		await mount();
		await expand();
		const row = rows("[class*='_sessionMain_']").find((element) => element.textContent?.includes("第二问"));
		await click(row);

		const active = rows("[class*='_sessionRow_']").filter((element) => element.dataset.active === "true");
		expect(active[0]?.textContent).toContain("第二问");
	});
});

describe("the filter", () => {
	it("keeps the matching session and hides the project that has none", async () => {
		await mount(
			payload({
				workspaces: [workspace(CWD, "alpha", true), workspace("/work/beta", "beta", true)],
				projects: [
					project(CWD, "alpha", [session(SESSION, "第一问"), session("/sessions/alpha2.jsonl", "第二问")]),
					project("/work/beta", "beta", [session("/sessions/beta.jsonl", "写文档")]),
				],
			}),
		);

		await expand();
		// The field only exists while the search is open, so the query arrives the way it does
		// from a keystroke: through the input's own change handler.
		await click(rows("[class*='_sectionBtns_'] button")[0]);
		const input = container?.querySelector<HTMLInputElement>("input");
		if (input !== null && input !== undefined) {
			await act(async () => {
				const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
				setter?.call(input, "第二问");
				input.dispatchEvent(new Event("input", { bubbles: true }));
			});
			await settle();
		}

		expect(text()).toContain("第二问");
		expect(text()).not.toContain("写文档");
	});
});

describe("a collapsed rail", () => {
	it("arrives collapsed on a window narrower than 1100 pixels", async () => {
		await mount();

		// 1024 is jsdom's window; the rail's own default is the honest one for a narrow screen.
		expect(console_?.state.sidebarCollapsed).toBe(true);
		expect(text()).not.toContain("第一问");
	});

	it("keeps the three buttons and drops the brand", async () => {
		await mount();
		await expand();
		await act(async () => {
			console_?.setSidebarCollapsed(true);
		});
		await settle();

		expect(text()).not.toContain("LitePi");
		expect(rows("button").length).toBeGreaterThanOrEqual(3);
		expect(text()).not.toContain("第一问");
	});
});
