/**
 * @vitest-environment jsdom
 *
 * The row menu: four items for a project, three for a session, and the keyboard rules a
 * `role="menu"` promises.
 *
 * The menu is portalled out of the rail, so the interesting parts are the ones a portal breaks:
 * focus has to move in on open and back out to the button that opened it, and a pointerdown on
 * that button must not be read as a click elsewhere.
 */

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type OpenMenu, SidebarMenus } from "../../web/src/features/sidebar/chrome/SidebarMenus.tsx";
import type { WorkspaceInfo } from "../../web/src/api/types.ts";
import { stubLayoutApis } from "../dom-stubs.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
stubLayoutApis();

const PROJECT_MENU: OpenMenu = { kind: "project", cwd: "/work/alpha", name: "alpha", top: 120, left: 40 };
const SESSION_MENU: OpenMenu = {
	kind: "session",
	cwd: "/work/alpha",
	path: "/work/alpha/.pi/sessions/a.jsonl",
	title: "写测试",
	top: 200,
	left: 60,
};

const WORKSPACES: WorkspaceInfo[] = [
	{ cwd: "/work/alpha", name: "alpha", running: true, busy: true, sessions: ["a.jsonl", "b.jsonl"] },
	{ cwd: "/work/beta", name: "beta", running: false, busy: false, sessions: [] },
] as unknown as WorkspaceInfo[];

let root: ReturnType<typeof createRoot> | null = null;
let container: HTMLDivElement | null = null;
let handlers: ReturnType<typeof makeHandlers>;
let writeText: ReturnType<typeof vi.fn>;

function makeHandlers() {
	return {
		onClose: vi.fn(),
		onStartSession: vi.fn(),
		onRenameSession: vi.fn(),
		onDeleteSession: vi.fn(),
		onStop: vi.fn(),
		onDeleteProject: vi.fn(),
	};
}

async function mount(menu: OpenMenu, liveSessions = new Map<string, boolean>()): Promise<void> {
	container = document.createElement("div");
	document.body.append(container);
	root = createRoot(container);
	await act(async () => {
		root?.render(
			createElement(SidebarMenus, {
				menu,
				workspaces: WORKSPACES,
				liveSessions,
				...handlers,
			}),
		);
	});
	await settle();
}

async function settle(): Promise<void> {
	for (let round = 0; round < 2; round += 1) {
		await act(async () => {
			await Promise.resolve();
		});
	}
}

const menu = (): HTMLElement => {
	const element = document.querySelector<HTMLElement>("[role='menu']");
	if (element === null) throw new Error("no menu");
	return element;
};

const items = (): HTMLButtonElement[] => [...document.querySelectorAll<HTMLButtonElement>("[role='menuitem']")];

const labels = (): string[] => items().map((item) => (item.textContent ?? "").trim());

async function click(item: Element): Promise<void> {
	await act(async () => {
		item.dispatchEvent(new MouseEvent("click", { bubbles: true }));
	});
	await settle();
}

async function press(key: string): Promise<void> {
	await act(async () => {
		menu().dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
	});
	await settle();
}

beforeEach(() => {
	handlers = makeHandlers();
	writeText = vi.fn(async () => {});
	Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
});

afterEach(() => {
	act(() => root?.unmount());
	root = null;
	container?.remove();
	container = null;
});

describe("what a project row offers", () => {
	it("lists the directory's four actions, in the order they act on the files", async () => {
		await mount(PROJECT_MENU);

		expect(labels()).toEqual([
			"+ 在此新建会话",
			"⧉ 复制工作目录路径",
			"■ 关闭项目进程",
			"✕ 删除项目…",
		]);
	});

	it("places itself at the point it was given, out of the rail", async () => {
		await mount(PROJECT_MENU);

		expect(menu().style.top).toBe("120px");
		expect(menu().style.left).toBe("40px");
	});

	it("refuses to close a process that is not running", async () => {
		await mount({ ...PROJECT_MENU, cwd: "/work/beta", name: "beta" });

		// Nothing to stop: the item is there so the menu does not change shape, and disabled so
		// it cannot be pressed.
		const stop = items()[2];
		expect(stop?.disabled).toBe(true);
	});

	it("offers to close the process once the project has one", async () => {
		await mount(PROJECT_MENU);

		expect(items()[2]?.disabled).toBe(false);
	});

	it("carries the live count and the busy flag into the stop dialog", async () => {
		await mount(PROJECT_MENU);
		await click(items()[2] as Element);

		expect(handlers.onStop).toHaveBeenCalledWith({
			kind: "project",
			cwd: "/work/alpha",
			name: "alpha",
			live: 2,
			busy: true,
		});
		// The action and the dismissal happen in that order, so the dialog opens over a rail
		// that has already put the menu away.
		expect(handlers.onClose).toHaveBeenCalled();
	});

	it("copies the directory path and nothing else", async () => {
		await mount(PROJECT_MENU);
		await click(items()[1] as Element);

		expect(writeText).toHaveBeenCalledWith("/work/alpha");
		expect(handlers.onClose).toHaveBeenCalled();
	});

	it("starts a session in the row's own directory", async () => {
		await mount(PROJECT_MENU);
		await click(items()[0] as Element);

		expect(handlers.onStartSession).toHaveBeenCalledWith("/work/alpha");
		expect(handlers.onClose).toHaveBeenCalled();
	});

	it("names the project in the delete dialog", async () => {
		await mount(PROJECT_MENU);
		await click(items()[3] as Element);

		expect(handlers.onDeleteProject).toHaveBeenCalledWith({ cwd: "/work/alpha", name: "alpha" });
	});
});

describe("what a session row offers", () => {
	it("lists rename and delete when the session has no process", async () => {
		await mount(SESSION_MENU);

		expect(labels()).toEqual(["✎ 重命名会话", "✕ 删除会话…"]);
	});

	it("adds the stop item only while the session has a live process", async () => {
		await mount(SESSION_MENU, new Map([["/work/alpha/.pi/sessions/a.jsonl", true]]));

		expect(labels()).toEqual(["✎ 重命名会话", "■ 停止会话进程", "✕ 删除会话…"]);
	});

	it("passes the session's busy flag to the stop dialog", async () => {
		await mount(SESSION_MENU, new Map([["/work/alpha/.pi/sessions/a.jsonl", true]]));
		await click(items()[1] as Element);

		expect(handlers.onStop).toHaveBeenCalledWith({
			kind: "session",
			path: "/work/alpha/.pi/sessions/a.jsonl",
			title: "写测试",
			busy: true,
		});
	});

	it("names the session in the rename dialog", async () => {
		await mount(SESSION_MENU);
		await click(items()[0] as Element);

		expect(handlers.onRenameSession).toHaveBeenCalledWith({
			cwd: "/work/alpha",
			path: "/work/alpha/.pi/sessions/a.jsonl",
			title: "写测试",
		});
	});

	it("names the session in the delete dialog", async () => {
		await mount(SESSION_MENU);
		await click(items()[1] as Element);

		expect(handlers.onDeleteSession).toHaveBeenCalledWith({
			cwd: "/work/alpha",
			path: "/work/alpha/.pi/sessions/a.jsonl",
			title: "写测试",
		});
	});
});

describe("the keyboard", () => {
	it("puts focus on the first item as soon as it opens", async () => {
		await mount(PROJECT_MENU);

		expect(document.activeElement).toBe(items()[0]);
	});

	it("gives focus back to the button that opened it", async () => {
		const opener = document.createElement("button");
		opener.setAttribute("data-more-btn", "true");
		document.body.append(opener);
		opener.focus();

		await mount(PROJECT_MENU);
		expect(document.activeElement).toBe(items()[0]);

		act(() => root?.unmount());
		root = null;
		await settle();

		expect(document.activeElement).toBe(opener);
		opener.remove();
	});

	it("walks the items and wraps at both ends", async () => {
		await mount(PROJECT_MENU);
		expect(document.activeElement).toBe(items()[0]);

		await press("ArrowDown");
		expect(document.activeElement).toBe(items()[1]);

		await press("ArrowUp");
		await press("ArrowUp");
		// Up from the first item is the last one, not a dead key.
		expect(document.activeElement).toBe(items()[3]);
	});

	it("goes to the ends on Home and End", async () => {
		await mount(PROJECT_MENU);

		await press("End");
		expect(document.activeElement).toBe(items()[3]);

		await press("Home");
		expect(document.activeElement).toBe(items()[0]);
	});

	it("skips a disabled item when it walks", async () => {
		await mount({ ...PROJECT_MENU, cwd: "/work/beta", name: "beta" });
		// The third item is disabled here: Down from the second must land on the fourth.
		await press("ArrowDown");
		await press("ArrowDown");

		expect(document.activeElement).toBe(items()[3]);
	});

	it("closes on Escape and keeps the key from the console", async () => {
		await mount(PROJECT_MENU);
		const event = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });

		await act(async () => {
			window.dispatchEvent(event);
		});
		await settle();

		expect(handlers.onClose).toHaveBeenCalled();
		// Prevented, or the same Escape would also arm the console's abort.
		expect(event.defaultPrevented).toBe(true);
	});
});

describe("dismissing", () => {
	it("closes when the pointer goes down anywhere else", async () => {
		await mount(PROJECT_MENU);

		await act(async () => {
			document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
		});
		await settle();

		expect(handlers.onClose).toHaveBeenCalled();
	});

	it("stays open when the pointer goes down inside it", async () => {
		await mount(PROJECT_MENU);

		await act(async () => {
			items()[0]?.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
		});
		await settle();

		expect(handlers.onClose).not.toHaveBeenCalled();
	});

	it("stays open when the pointer goes down on the button that opened it", async () => {
		await mount(PROJECT_MENU);
		const opener = document.createElement("button");
		opener.setAttribute("data-more-btn", "true");
		document.body.append(opener);

		await act(async () => {
			opener.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
		});
		await settle();

		// The press belongs to the row, which toggles the menu itself; closing here would
		// close and immediately reopen it.
		expect(handlers.onClose).not.toHaveBeenCalled();
		opener.remove();
	});
});
