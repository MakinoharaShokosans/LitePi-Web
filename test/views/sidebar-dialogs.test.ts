/**
 * @vitest-environment jsdom
 *
 * The rail's four dialogs: a rename, an add, and the two confirmations that stand in front of a
 * stopped process or a deleted file.
 *
 * What they own is the form: a refusal belongs to the attempt that caused it, a blank name is
 * not a rename, and a confirmation says what it is about to end before it ends it.
 */

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	AddProjectModal,
	DeleteSessionModal,
	RenameSessionModal,
	StopProcessModal,
} from "../../web/src/features/sidebar/dialogs/SidebarDialogs.tsx";
import { stubLayoutApis } from "../dom-stubs.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
stubLayoutApis();

const console_ = vi.hoisted(() => ({
	state: {
		projects: [
			{ cwd: "/work/gone", name: "gone", exists: false, sessions: [] },
			{ cwd: "/work/live", name: "live", exists: true, sessions: [] },
			{ cwd: "/work/open", name: "open", exists: true, sessions: [] },
		],
		workspaces: [{ cwd: "/work/open", name: "open", running: false, busy: false, sessions: [] }],
	},
	renameSession: vi.fn(),
	registerWorkspace: vi.fn(),
	stopSession: vi.fn(),
	closeWorkspace: vi.fn(),
	deleteSession: vi.fn(),
	browse: vi.fn(),
}));

vi.mock("../../web/src/state/console-store.tsx", () => ({ useConsole: () => console_ }));

let root: ReturnType<typeof createRoot> | null = null;
let container: HTMLDivElement | null = null;

async function mount(element: ReturnType<typeof createElement>): Promise<void> {
	container = document.createElement("div");
	document.body.append(container);
	root = createRoot(container);
	await render(element);
}

async function render(element: ReturnType<typeof createElement>): Promise<void> {
	await act(async () => {
		root?.render(element);
	});
	await settle();
}

async function settle(): Promise<void> {
	for (let round = 0; round < 3; round += 1) {
		await act(async () => {
			await Promise.resolve();
		});
	}
}

const dialog = (): HTMLElement | null => document.querySelector<HTMLElement>("[role='dialog']");

const text = (): string => (dialog()?.textContent ?? "").replace(/\s+/g, " ");

const field = (): HTMLInputElement => {
	const element = dialog()?.querySelector<HTMLInputElement>("input");
	if (element === null || element === undefined) throw new Error("no input");
	return element;
};

const button = (label: string): HTMLButtonElement => {
	const found = [...(dialog()?.querySelectorAll<HTMLButtonElement>("button") ?? [])].find(
		(candidate) => (candidate.textContent ?? "").trim() === label,
	);
	if (found === undefined) throw new Error(`no button ${label}`);
	return found;
};

/** The two footer buttons: close then confirm. */
const footer = (index: number): HTMLButtonElement => {
	const buttons = dialog()?.querySelectorAll<HTMLButtonElement>("[class*='_footer_'] button");
	const found = buttons?.[index];
	if (found === undefined) throw new Error(`no footer button ${index}`);
	return found;
};

async function click(element: Element | undefined): Promise<void> {
	await act(async () => {
		element?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
	});
	await settle();
}

async function type(value: string): Promise<void> {
	await act(async () => {
		const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
		setter?.call(field(), value);
		field().dispatchEvent(new Event("input", { bubbles: true }));
	});
	await settle();
}

async function press(key: string): Promise<void> {
	await act(async () => {
		field().dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
	});
	await settle();
}

beforeEach(() => {
	vi.clearAllMocks();
	console_.registerWorkspace.mockResolvedValue(undefined);
	console_.browse.mockResolvedValue({
		path: "/work/live",
		parent: "/work",
		roots: ["/work"],
		entries: [{ name: "inner", path: "/work/live/inner", kind: "dir", hidden: false }],
		problems: [],
	});
});

afterEach(() => {
	act(() => root?.unmount());
	root = null;
	container?.remove();
	container = null;
});

describe("renaming a session", () => {
	it("stays closed with no target", async () => {
		await mount(createElement(RenameSessionModal, { target: null, onTitle: vi.fn(), onClose: vi.fn() }));

		expect(dialog()).toBeNull();
	});

	it("shows the name it is renaming", async () => {
		await mount(
			createElement(RenameSessionModal, {
				target: { cwd: "/work/live", path: "/work/live/a.jsonl", title: "写测试" },
				onTitle: vi.fn(),
				onClose: vi.fn(),
			}),
		);

		expect(field().value).toBe("写测试");
	});

	it("submits the typed name, trimmed, on Enter", async () => {
		const onTitle = vi.fn();
		const onClose = vi.fn();
		const target = { cwd: "/work/live", path: "/work/live/a.jsonl", title: "写测试" };
		await mount(createElement(RenameSessionModal, { target, onTitle, onClose }));

		// The sidebar holds the draft, so typing goes out and the new name comes back in.
		await type("  新名字  ");
		await render(
			createElement(RenameSessionModal, { target: { ...target, title: "  新名字  " }, onTitle, onClose }),
		);
		expect(onTitle).toHaveBeenCalledWith("  新名字  ");
		await press("Enter");

		expect(console_.renameSession).toHaveBeenCalledWith("/work/live", "/work/live/a.jsonl", "新名字");
		expect(onClose).toHaveBeenCalled();
	});

	it("refuses a name that is only spaces", async () => {
		const onClose = vi.fn();
		await mount(
			createElement(RenameSessionModal, {
				target: { cwd: "/work/live", path: "/work/live/a.jsonl", title: "   " },
				onTitle: vi.fn(),
				onClose,
			}),
		);
		await click(footer(1));

		// Nothing to write: a blank name would erase the one the session has.
		expect(console_.renameSession).not.toHaveBeenCalled();
		expect(onClose).not.toHaveBeenCalled();
	});

	it("cancels from the close button without writing", async () => {
		const onClose = vi.fn();
		await mount(
			createElement(RenameSessionModal, {
				target: { cwd: "/work/live", path: "/work/live/a.jsonl", title: "写测试" },
				onTitle: vi.fn(),
				onClose,
			}),
		);
		await click(footer(0));

		expect(console_.renameSession).not.toHaveBeenCalled();
		expect(onClose).toHaveBeenCalled();
	});
});

describe("adding a project", () => {
	it("registers the typed path, trimmed, and puts the field back to empty", async () => {
		const onClose = vi.fn();
		await mount(createElement(AddProjectModal, { open: true, onClose }));

		await type("  /work/live  ");
		await press("Enter");

		expect(console_.registerWorkspace).toHaveBeenCalledWith("/work/live");
		expect(onClose).toHaveBeenCalled();
		// Cleared, so reopening the dialog does not offer the path just added.
		expect(field().value).toBe("");
	});

	it("registers nothing for an empty field", async () => {
		await mount(createElement(AddProjectModal, { open: true, onClose: vi.fn() }));
		await press("Enter");

		expect(console_.registerWorkspace).not.toHaveBeenCalled();
	});

	it("keeps a refused path in the field and says why", async () => {
		console_.registerWorkspace.mockRejectedValue(new Error("目录不存在"));
		const onClose = vi.fn();
		await mount(createElement(AddProjectModal, { open: true, onClose }));

		await type("/nope");
		await press("Enter");

		expect(text()).toContain("目录不存在");
		expect(onClose).not.toHaveBeenCalled();
		expect(field().value).toBe("/nope");
	});

	it("forgets the refusal once the dialog is closed", async () => {
		console_.registerWorkspace.mockRejectedValue(new Error("目录不存在"));
		const onClose = vi.fn();
		await mount(createElement(AddProjectModal, { open: true, onClose }));
		await type("/nope");
		await press("Enter");
		expect(text()).toContain("目录不存在");

		await render(createElement(AddProjectModal, { open: false, onClose }));
		await render(createElement(AddProjectModal, { open: true, onClose }));

		// A reason belongs to the attempt that caused it; a reopened dialog has made none.
		expect(text()).not.toContain("目录不存在");
	});

	it("registers the directory the browser was stepped into", async () => {
		const onClose = vi.fn();
		await mount(createElement(AddProjectModal, { open: true, onClose }));

		const pick = [...(dialog()?.querySelectorAll<HTMLButtonElement>("button") ?? [])].find((candidate) =>
			(candidate.className ?? "").includes("pickButton"),
		);
		await click(pick);

		expect(console_.registerWorkspace).toHaveBeenCalledWith("/work/live");
		expect(onClose).toHaveBeenCalled();
	});

	it("offers the projects that have sessions but are not on the rail", async () => {
		await mount(createElement(AddProjectModal, { open: true, onClose: vi.fn() }));

		// "open" is already on the rail, so it is not a suggestion.
		expect(text()).toContain("已有会话的项目");
		expect(text()).toContain("/work/live");
		expect(text()).not.toContain("/work/open");
	});

	it("marks a suggestion whose directory is gone, and refuses to add it", async () => {
		await mount(createElement(AddProjectModal, { open: true, onClose: vi.fn() }));
		const stale = [...(dialog()?.querySelectorAll<HTMLButtonElement>("button") ?? [])].find((candidate) =>
			(candidate.textContent ?? "").includes("/work/gone"),
		);

		expect(text()).toContain("目录已不存在");
		expect(stale?.disabled).toBe(true);
		await click(stale);
		expect(console_.registerWorkspace).not.toHaveBeenCalled();
	});

	it("adds a suggestion that is still on disk", async () => {
		await mount(createElement(AddProjectModal, { open: true, onClose: vi.fn() }));
		const suggestion = [...(dialog()?.querySelectorAll<HTMLButtonElement>("button") ?? [])].find((candidate) =>
			(candidate.textContent ?? "").includes("/work/live"),
		);
		await click(suggestion);

		expect(console_.registerWorkspace).toHaveBeenCalledWith("/work/live");
	});
});

describe("confirming a stop", () => {
	it("says how many processes a project would end", async () => {
		await mount(
			createElement(StopProcessModal, {
				target: { kind: "project", cwd: "/work/live", name: "live", live: 3, busy: false },
				onClose: vi.fn(),
			}),
		);

		expect(text()).toContain("关闭项目确认");
		expect(text()).toContain("会结束这个目录下 3 个 pi 进程");
		expect(text()).toContain("会话文件保留");
		// Nothing is running, so nothing about an interrupted turn.
		expect(text()).not.toContain("回合正在运行");
		expect(text()).toContain("live");
	});

	it("warns that a running turn would be interrupted", async () => {
		await mount(
			createElement(StopProcessModal, {
				target: { kind: "project", cwd: "/work/live", name: "live", live: 1, busy: true },
				onClose: vi.fn(),
			}),
		);

		expect(text()).toContain("其中有回合正在运行");
	});

	it("closes the whole project's processes", async () => {
		const onClose = vi.fn();
		await mount(
			createElement(StopProcessModal, {
				target: { kind: "project", cwd: "/work/live", name: "live", live: 1, busy: false },
				onClose,
			}),
		);
		await click(button("停止进程"));

		expect(console_.closeWorkspace).toHaveBeenCalledWith("/work/live");
		expect(console_.stopSession).not.toHaveBeenCalled();
		expect(onClose).toHaveBeenCalled();
	});

	it("stops one session and says whether it was mid-turn", async () => {
		const onClose = vi.fn();
		await mount(
			createElement(StopProcessModal, {
				target: { kind: "session", path: "/work/live/a.jsonl", title: "写测试", busy: true },
				onClose,
			}),
		);

		expect(text()).toContain("停止会话确认");
		expect(text()).toContain("停止会中断当前回合");
		expect(text()).toContain("写测试");

		await click(button("停止进程"));
		expect(console_.stopSession).toHaveBeenCalledWith("/work/live/a.jsonl");
		expect(console_.closeWorkspace).not.toHaveBeenCalled();
		expect(onClose).toHaveBeenCalled();
	});

	it("promises a restart for an idle session instead of an interruption", async () => {
		await mount(
			createElement(StopProcessModal, {
				target: { kind: "session", path: "/work/live/a.jsonl", title: "写测试", busy: false },
				onClose: vi.fn(),
			}),
		);

		expect(text()).toContain("下次点开时会重新启动 pi");
		expect(text()).not.toContain("中断当前回合");
	});

	it("cancels without stopping anything", async () => {
		const onClose = vi.fn();
		await mount(
			createElement(StopProcessModal, {
				target: { kind: "session", path: "/work/live/a.jsonl", title: "写测试", busy: true },
				onClose,
			}),
		);
		await click(footer(0));

		expect(console_.stopSession).not.toHaveBeenCalled();
		expect(onClose).toHaveBeenCalled();
	});
});

describe("confirming a delete", () => {
	it("names the session and warns that the file is gone for good", async () => {
		await mount(
			createElement(DeleteSessionModal, {
				target: { cwd: "/work/live", path: "/work/live/a.jsonl", title: "写测试" },
				onClose: vi.fn(),
			}),
		);

		expect(text()).toContain("删除会话确认");
		expect(text()).toContain("无法恢复");
		expect(text()).toContain("写测试");
	});

	it("deletes the file and then closes", async () => {
		const onClose = vi.fn();
		await mount(
			createElement(DeleteSessionModal, {
				target: { cwd: "/work/live", path: "/work/live/a.jsonl", title: "写测试" },
				onClose,
			}),
		);
		await click(button("删除会话"));

		expect(console_.deleteSession).toHaveBeenCalledWith("/work/live", "/work/live/a.jsonl");
		expect(onClose).toHaveBeenCalled();
	});

	it("deletes nothing when cancelled", async () => {
		const onClose = vi.fn();
		await mount(
			createElement(DeleteSessionModal, {
				target: { cwd: "/work/live", path: "/work/live/a.jsonl", title: "写测试" },
				onClose,
			}),
		);
		await click(footer(0));

		expect(console_.deleteSession).not.toHaveBeenCalled();
		expect(onClose).toHaveBeenCalled();
	});
});
