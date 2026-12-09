/**
 * @vitest-environment jsdom
 *
 * The right-hand drawer: one shell, three read-only panels, and the rule that the content
 * outlives the state by one transition so closing slides away what the operator was reading.
 *
 * The shell is always in the DOM on purpose — an element inserted with `data-open="true"` has
 * no previous style to transition from, so a mount-on-open drawer pops in. That makes the
 * interesting assertions about attributes rather than about presence.
 */

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { InspectorDrawer } from "../../web/src/features/inspector/InspectorDrawer.tsx";
import { stubLayoutApis } from "../dom-stubs.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
stubLayoutApis();

const console_ = vi.hoisted(() => ({
	state: {
		inspector: null as "session" | "files" | "extension" | null,
		connection: "bridge",
		session: { sessionId: "s1", messageCount: 4 },
		project: { name: "work", cwd: "/work" },
		stats: null,
		turns: [] as unknown[],
		queued: { steering: [], followUp: [] },
		extensionWidgets: {} as Record<string, string[]>,
		extensionStatus: {} as Record<string, string>,
	},
	setInspector: vi.fn(),
	// The files panel has its own test; here it only has to mount.
	listFiles: vi.fn(async () => ({ files: [], truncated: false })),
	setDraft: vi.fn(),
}));

vi.mock("../../web/src/state/console-store.tsx", () => ({ useConsole: () => console_ }));

let root: ReturnType<typeof createRoot> | null = null;
let container: HTMLDivElement | null = null;
/** Re-renders the shell after the state object changed, the way a store update would. */
let rerender: () => Promise<void>;

async function mount(): Promise<void> {
	container = document.createElement("div");
	document.body.append(container);
	root = createRoot(container);
	rerender = async () => {
		await act(async () => {
			root?.render(createElement(InspectorDrawer));
		});
		await settle();
	};
	await rerender();
}

async function settle(): Promise<void> {
	for (let round = 0; round < 3; round += 1) {
		await act(async () => {
			await Promise.resolve();
		});
	}
}

const drawer = (): HTMLElement => {
	const element = document.querySelector<HTMLElement>("aside[class*='_drawer_']");
	if (element === null) throw new Error("no drawer");
	return element;
};

const text = (): string => (container?.textContent ?? "").replace(/\s+/g, " ");

const closeButton = (): HTMLButtonElement => {
	const button = drawer().querySelector<HTMLButtonElement>("button[class*='eng-icon-btn']");
	if (button === null) throw new Error("no close button");
	return button;
};

async function click(element: Element): Promise<void> {
	await act(async () => {
		element.dispatchEvent(new MouseEvent("click", { bubbles: true }));
	});
	await settle();
}

beforeEach(() => {
	vi.clearAllMocks();
	console_.state.inspector = null;
	console_.state.extensionWidgets = {};
	console_.state.extensionStatus = {};
});

afterEach(() => {
	act(() => root?.unmount());
	root = null;
	container?.remove();
	container = null;
	vi.useRealTimers();
});

describe("closed", () => {
	it("is in the DOM, out of the tab order and out of the reading order", async () => {
		await mount();

		// Mounted so the slide has something to leave from; inert so it takes nothing from the
		// console behind it.
		expect(drawer().getAttribute("data-open")).toBe("false");
		expect(drawer().getAttribute("aria-hidden")).toBe("true");
		expect(drawer().hasAttribute("inert")).toBe(true);
	});

	it("draws no panel body until one was opened", async () => {
		await mount();

		// The header is part of the shell; the body is what a panel brings.
		expect(document.querySelector("[class*='_body_']")).toBeNull();
	});
});

describe("opening a panel", () => {
	it("names the panel in the drawer's own label", async () => {
		console_.state.inspector = "files";
		await mount();

		expect(drawer().getAttribute("data-open")).toBe("true");
		expect(drawer().getAttribute("aria-label")).toBe("项目目录");
		expect(drawer().hasAttribute("inert")).toBe(false);
	});

	it("swaps the body when another panel is chosen, without emptying the shell first", async () => {
		console_.state.inspector = "session";
		await mount();
		expect(text()).toContain("会话");

		console_.state.inspector = "extension";
		await rerender();

		// The keyed body is replaced in the same render: no frame with an empty drawer.
		expect(drawer().getAttribute("aria-label")).toBe("扩展面板");
		expect(text()).toContain("这个会话的扩展还没有写任何东西");
	});

	it("closes from the close button and from the backdrop", async () => {
		console_.state.inspector = "session";
		await mount();
		await click(closeButton());
		expect(console_.setInspector).toHaveBeenCalledWith(null);

		const backdrop = document.querySelector("button[class*='_backdrop_']");
		await click(backdrop as Element);
		expect(console_.setInspector).toHaveBeenCalledTimes(2);
	});
});

describe("closing", () => {
	it("keeps the content for one transition, then drops it", async () => {
		vi.useFakeTimers();
		console_.state.inspector = "session";
		await mount();
		expect(text()).toContain("会话");

		console_.state.inspector = null;
		await act(async () => {
			root?.render(createElement(InspectorDrawer));
		});
		await act(async () => {
			await vi.advanceTimersByTimeAsync(0);
		});

		// Still drawn while the drawer slides out, or the slide would reveal an empty frame.
		expect(drawer().getAttribute("data-open")).toBe("false");
		expect(text()).toContain("会话");

		await act(async () => {
			await vi.advanceTimersByTimeAsync(300);
		});
		expect(document.querySelector("[class*='_body_']")).toBeNull();
	});

	it("comes back with its body when it is reopened", async () => {
		vi.useFakeTimers();
		console_.state.inspector = "session";
		await mount();
		console_.state.inspector = null;
		await act(async () => {
			root?.render(createElement(InspectorDrawer));
		});
		await act(async () => {
			await vi.advanceTimersByTimeAsync(300);
		});
		expect(document.querySelector("[class*='_body_']")).toBeNull();

		console_.state.inspector = "session";
		await act(async () => {
			root?.render(createElement(InspectorDrawer));
		});
		await act(async () => {
			await vi.advanceTimersByTimeAsync(0);
		});

		expect(text()).toContain("会话");
	});
});

describe("the extension panel", () => {
	it("draws a status row per key and a block per widget", async () => {
		console_.state.inspector = "extension";
		console_.state.extensionStatus = { children: "2 running" };
		console_.state.extensionWidgets = { subagents: ["a1: 正在读文件", "a2: 完成"] };
		await mount();

		expect(text()).toContain("状态");
		expect(text()).toContain("children");
		expect(text()).toContain("2 running");
		expect(text()).toContain("subagents");
		expect(text()).toContain("a1: 正在读文件");
	});

	it("keeps an empty line as a line, not as nothing", async () => {
		console_.state.inspector = "extension";
		console_.state.extensionWidgets = { subagents: ["第一行", "", "第三行"] };
		await mount();

		const block = document.querySelector<HTMLElement>("[class*='_widgetLines_']");
		// A blank line in an extension's layout is a blank line, not a collapsed gap.
		expect(block?.children).toHaveLength(3);
		expect(block?.children[1]?.textContent).toBe("\u00a0");
	});
});
