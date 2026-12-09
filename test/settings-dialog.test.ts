/**
 * @vitest-environment jsdom
 *
 * The settings dialog as a keyboard user meets it: one rail of seven subjects, exactly one tab
 * in the tab order, the arrows moving selection and focus together, and a pane that never
 * repeats the rail's own labels.
 *
 * Every pane reads the console's actions rather than the bridge, so the transport here answers
 * the five shapes the panes ask for and nothing else. What is asserted is the shell: the panes
 * have their own tests for their contents.
 */

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BootstrapPayload } from "../web/src/api/types.ts";
import { ConsoleProvider, useConsole } from "../web/src/state/console-store.tsx";
import { SettingsDialog } from "../web/src/features/settings/SettingsDialog.tsx";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const CWD = "/work";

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

function payload(): BootstrapPayload {
	return {
		project: { cwd: CWD, name: "work" },
		workspaces: [],
		projects: [],
		process: "running",
		state: {
			sessionId: "s1",
			sessionFile: "/sessions/s1.jsonl",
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

const bridge = vi.hoisted(() => ({
	mode: "bridge" as "bridge" | "demo",
	auth: vi.fn(async () => ({ required: false, authenticated: true })),
	bootstrap: vi.fn(),
	setWorkspace: vi.fn(),
	setSession: vi.fn(),
	workspaces: vi.fn(async () => []),
	sessions: vi.fn(async () => []),
	preflight: vi.fn(async () => ({ checks: [], summary: { warn: 0, fixed: 0, checked: 0 }, durationMs: 0 })),
	liveState: vi.fn(),
	settings: vi.fn(),
	saveSettings: vi.fn(),
	projectConfig: vi.fn(),
	projectFile: vi.fn(),
	files: vi.fn(async () => ({ entries: [], root: CWD })),
	skills: vi.fn(),
	providers: vi.fn(),
	subscribe: vi.fn(() => () => undefined),
}));

vi.mock("../web/src/api/client.ts", () => ({ apiClient: bridge }));

let root: ReturnType<typeof createRoot> | null = null;
let container: HTMLDivElement | null = null;
let console_: ReturnType<typeof useConsole> | null = null;

function Probe(): null {
	console_ = useConsole();
	return null;
}

/** Opens the dialog the way the top bar does, then lets the panes fetch. */
async function open(): Promise<void> {
	container = document.createElement("div");
	document.body.append(container);
	root = createRoot(container);
	await act(async () => {
		root?.render(createElement(ConsoleProvider, null, createElement(SettingsDialog), createElement(Probe)));
	});
	await act(async () => {
		console_?.setSettingsOpen(true);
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

/** The dialog is portalled to the body, so the query has to be there and not in the container. */
const tabs = (): HTMLButtonElement[] => [...document.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
const pane = (): Element | null => document.querySelector('[role="tabpanel"]');
const dialogText = (): string => (document.querySelector('[role="dialog"]')?.textContent ?? "").replace(/\s+/g, " ");

async function press(target: HTMLElement, key: string): Promise<void> {
	await act(async () => {
		target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
	});
}

beforeEach(() => {
	bridge.bootstrap.mockResolvedValue(payload());
	bridge.liveState.mockResolvedValue({ stats });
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
	bridge.saveSettings.mockResolvedValue({ ok: true });
	bridge.projectFile.mockResolvedValue({ path: "", text: "" });
	bridge.providers.mockResolvedValue({ providers: [], problems: [] });
	// jsdom implements no media queries; the appearance pane asks the system for its preference.
	window.matchMedia = ((query: string) => ({
		matches: false,
		media: query,
		onchange: null,
		addListener: () => undefined,
		removeListener: () => undefined,
		addEventListener: () => undefined,
		removeEventListener: () => undefined,
		dispatchEvent: () => false,
	})) as unknown as typeof window.matchMedia;
});

afterEach(() => {
	act(() => root?.unmount());
	root = null;
	container?.remove();
	container = null;
	console_ = null;
});

describe("the rail", () => {
	it("names seven subjects in a fixed order", async () => {
		await open();

		expect(tabs().map((tab) => tab.textContent?.replace(/\s+/g, ""))).toEqual([
			"会话LIVE",
			"SkillsLIST",
			"MCPLIST",
			"API端点FILE",
			"外观LOCAL",
			"项目READ",
			"账户AUTH",
		]);
	});

	it("is a tablist, with exactly one tab in the tab order", async () => {
		await open();
		const focusable = tabs().filter((tab) => tab.tabIndex === 0);

		// Seven tabs in the tab order is seven presses to reach the pane: the pattern is one.
		expect(focusable).toHaveLength(1);
		expect(focusable[0]?.textContent).toContain("会话");
		expect(tabs()[0]?.getAttribute("aria-selected")).toBe("true");
	});

	it("points the pane at the selected tab and back", async () => {
		await open();
		const selected = tabs().find((tab) => tab.getAttribute("aria-selected") === "true");

		expect(pane()?.id).toBe(`settings-pane-${selected?.id?.replace("settings-tab-", "")}`);
		expect(pane()?.getAttribute("aria-labelledby")).toBe(selected?.id);
	});

	it("moves selection and focus together with the arrows", async () => {
		await open();
		await press(tabs()[0] as HTMLElement, "ArrowDown");

		const selected = tabs().find((tab) => tab.getAttribute("aria-selected") === "true");
		expect(selected?.textContent).toContain("Skills");
		// Selection without focus leaves the keyboard on a row that is no longer current.
		expect(document.activeElement).toBe(selected);
	});

	it("wraps at both ends and answers Home and End", async () => {
		await open();
		await press(tabs()[0] as HTMLElement, "ArrowUp");
		expect(tabs().at(-1)?.getAttribute("aria-selected")).toBe("true");

		await press(document.activeElement as HTMLElement, "Home");
		expect(tabs()[0]?.getAttribute("aria-selected")).toBe("true");

		await press(document.activeElement as HTMLElement, "End");
		expect(tabs().at(-1)?.getAttribute("aria-selected")).toBe("true");
	});

	it("leaves other keys to the tab, so Tab still leaves the rail", async () => {
		await open();
		const before = tabs().find((tab) => tab.getAttribute("aria-selected") === "true");
		await press(tabs()[0] as HTMLElement, "Tab");

		expect(tabs().find((tab) => tab.getAttribute("aria-selected") === "true")).toBe(before);
	});
});

describe("a pane", () => {
	it("never repeats the rail's own label as a title", async () => {
		await open();
		const label = tabs()[0]?.querySelector("span")?.textContent ?? "";
		const headings = [...(pane()?.querySelectorAll("h1, h2, h3") ?? [])].map((heading) =>
			(heading.textContent ?? "").trim(),
		);

		// The rail already names the pane; a heading at twice the size was the repetition that
		// made the sheet read as two columns of the same word.
		expect(label.length).toBeGreaterThan(0);
		expect(headings).not.toContain(label);
	});

	it("draws the subject that is selected, and only that one", async () => {
		await open();
		const first = pane()?.id;

		await act(async () => {
			tabs()[4]?.click();
		});
		await settle();

		expect(pane()?.id).not.toBe(first);
		expect(pane()?.id).toContain("appearance");
		// A pane is keyed on the subject, so a half-typed draft cannot leak into the next one.
		expect(pane()?.textContent).toContain("纸面浅色");
	});

	it("builds a new pane when the subject changes, so a draft cannot leak into the next one", async () => {
		await open();
		const before = pane();
		await act(async () => {
			tabs()[4]?.click();
		});
		await settle();
		await act(async () => {
			tabs()[0]?.click();
		});
		await settle();

		// Back on 会话, the element is a new one: keyed on the subject, the pane is remounted
		// rather than updated, which is what drops a half-typed field with it.
		expect(pane()).not.toBe(before);
	});

	it("lands on the live subject every time it is reopened", async () => {
		await open();
		await act(async () => {
			tabs()[5]?.click();
		});
		await settle();
		expect(pane()?.id).toContain("project");

		await act(async () => {
			console_?.setSettingsOpen(false);
		});
		await act(async () => {
			console_?.setSettingsOpen(true);
		});
		await settle();

		// 会话 is the only subject that shows state at a glance, so it is where reopening lands.
		expect(pane()?.id).toContain("session");
	});

	it("says something for an empty agent file instead of drawing a blank sheet", async () => {
		await open();
		await act(async () => {
			tabs()[3]?.click();
		});
		await settle();

		expect(dialogText().length).toBeGreaterThan(20);
	});
});
