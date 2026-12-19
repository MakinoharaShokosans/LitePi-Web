/**
 * @vitest-environment jsdom
 *
 * One file's diff behind a dialog: the four states a reader can be in (reading, reading
 * failed, nothing changed, changed), and the line kinds that make a diff scannable.
 *
 * The load is the part worth pinning: a path that changes while the previous answer is in
 * flight must not paint that answer over the new file.
 */

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DiffPayload } from "../../web/src/api/types.ts";
import { DiffModal } from "../../web/src/features/stream/turn/DiffModal.tsx";
import { stubLayoutApis } from "../dom-stubs.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
stubLayoutApis();

const console_ = vi.hoisted(() => ({ loadDiff: vi.fn() }));

vi.mock("../../web/src/state/console-store.tsx", () => ({ useConsole: () => console_ }));

const DIFF: DiffPayload = {
	git: true,
	files: [
		{
			path: "web/src/App.tsx",
			insertions: 2,
			deletions: 1,
			revertable: true,
			diff: ["--- a/web/src/App.tsx", "+++ b/web/src/App.tsx", "@@ -1,2 +1,3 @@", " const a = 1;", "-old", "+new", "+two"].join(
				"\n",
			),
		},
	],
};

let root: ReturnType<typeof createRoot> | null = null;
let container: HTMLDivElement | null = null;
const onClose = vi.fn();

async function mount(path: string | null): Promise<void> {
	container = document.createElement("div");
	document.body.append(container);
	root = createRoot(container);
	await render(path);
}

async function render(path: string | null): Promise<void> {
	await act(async () => {
		root?.render(createElement(DiffModal, { path, onClose }));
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

const lines = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>("[class*='_line_']")];

beforeEach(() => {
	vi.clearAllMocks();
	console_.loadDiff.mockResolvedValue(DIFF);
});

afterEach(() => {
	act(() => root?.unmount());
	root = null;
	container?.remove();
	container = null;
	document.body.innerHTML = "";
});

describe("closed", () => {
	it("draws no dialog and asks for nothing", async () => {
		await mount(null);

		expect(dialog()).toBeNull();
		expect(console_.loadDiff).not.toHaveBeenCalled();
	});
});

describe("reading a diff", () => {
	it("asks the bridge for exactly the file it was given", async () => {
		await mount("web/src/App.tsx");

		expect(console_.loadDiff).toHaveBeenCalledWith(["web/src/App.tsx"]);
	});

	it("says it is reading until the answer lands", async () => {
		let resolve: (value: DiffPayload) => void = () => {};
		console_.loadDiff.mockReturnValue(
			new Promise<DiffPayload>((settle) => {
				resolve = settle;
			}),
		);
		await mount("web/src/App.tsx");

		expect(text()).toContain("读取 diff");
		expect(lines()).toHaveLength(0);

		await act(async () => {
			resolve(DIFF);
		});
		await settle();

		expect(text()).not.toContain("读取 diff");
	});

	it("names the file in the dialog's title and in the section", async () => {
		await mount("web/src/App.tsx");

		expect(dialog()?.textContent).toContain("web/src/App.tsx");
		expect(document.querySelector("[class*='_filePath_']")?.textContent).toBe("web/src/App.tsx");
	});

	it("shows both counts, signed", async () => {
		await mount("web/src/App.tsx");

		expect(text()).toContain("+2");
		expect(text()).toContain("−1");
	});

	it("classifies each line by its first character", async () => {
		await mount("web/src/App.tsx");

		// The header lines are meta, the hunk marker is a hunk, and the rest is the change.
		expect(lines().map((line) => line.dataset.kind)).toEqual([
			"meta",
			"meta",
			"hunk",
			"context",
			"del",
			"add",
			"add",
		]);
	});

	it("collapses and reopens each file independently", async () => {
		console_.loadDiff.mockResolvedValue({
			git: true,
			files: [
				{ ...DIFF.files[0]!, path: "a.ts", diff: "+a" },
				{ ...DIFF.files[0]!, path: "b.ts", diff: "-b" },
			],
		} satisfies DiffPayload);
		await mount("a.ts");
		const heads = (): HTMLButtonElement[] => [...document.querySelectorAll<HTMLButtonElement>("[class*='_fileHead_']")];
		expect(lines().map((line) => line.textContent)).toEqual(["+a", "-b"]);
		await act(async () => heads()[0]?.click());
		expect(heads()[0]?.getAttribute("aria-expanded")).toBe("false");
		expect(lines().map((line) => line.textContent)).toEqual(["-b"]);
		await act(async () => heads()[1]?.click());
		expect(lines()).toHaveLength(0);
		await act(async () => heads()[0]?.click());
		expect(lines().map((line) => line.textContent)).toEqual(["+a"]);
	});

	it("keeps diff rows at their content width inside the horizontally scrollable pre", async () => {
		console_.loadDiff.mockResolvedValue({
			git: true,
			files: [{ ...DIFF.files[0]!, diff: `+${"x".repeat(240)}` }],
		} satisfies DiffPayload);
		await mount("a.ts");
		const pre = document.querySelector<HTMLElement>("pre");
		const added = lines()[0];
		expect(pre?.className).toContain("diff");
		expect(added?.dataset.kind).toBe("add");
		expect(added?.className).toContain("line");
		expect(added?.textContent).toHaveLength(241);
	});

});

describe("the states that are not a diff", () => {
	it("reports a failed read instead of an empty diff", async () => {
		console_.loadDiff.mockRejectedValue(new Error("桥没有响应"));
		await mount("web/src/App.tsx");

		const notice = document.querySelector<HTMLElement>("[data-level='error']");
		expect(notice?.textContent).toBe("桥没有响应");
	});

	it("says a file has no lines to show rather than drawing an empty box", async () => {
		console_.loadDiff.mockResolvedValue({
			git: true,
			files: [{ path: "logo.png", insertions: 0, deletions: 0, revertable: false, diff: "" }],
		} satisfies DiffPayload);
		await mount("logo.png");

		expect(text()).toContain("没有可显示的行（新建文件或二进制）");
		expect(text()).toContain("无法还原");
	});

	it("says so when the bridge found no change at all", async () => {
		console_.loadDiff.mockResolvedValue({ git: false, files: [] } satisfies DiffPayload);
		await mount("web/src/App.tsx");

		expect(text()).toContain("桥没有找到这些文件的改动");
	});

	it("does not say that over a file that did change", async () => {
		await mount("web/src/App.tsx");

		// The empty answer and the full one are drawn by the same block; a missing condition
		// puts "no change" above the change itself.
		expect(text()).not.toContain("桥没有找到这些文件的改动");
	});

	it("tells a revert what it would be undoing", async () => {
		await mount("web/src/App.tsx");
		expect(text()).toContain("来自 git 工作区：还原等于 git checkout");

		// A snapshot diff is not a git one, and the footnote is what a revert would act on.
		console_.loadDiff.mockResolvedValue({ ...DIFF, git: false } satisfies DiffPayload);
		await render("b.ts");
		expect(text()).toContain("来自回合开始时的快照");
	});
});

describe("changing what is open", () => {
	it("asks again for the new file and drops the old one before the answer lands", async () => {
		await mount("a.ts");
		expect(lines()).toHaveLength(7);

		let resolve: (value: DiffPayload) => void = () => {};
		console_.loadDiff.mockReturnValue(
			new Promise<DiffPayload>((settle) => {
				resolve = settle;
			}),
		);
		await render("b.ts");

		// The previous file's lines are not a placeholder for the new one's.
		expect(console_.loadDiff).toHaveBeenLastCalledWith(["b.ts"]);
		expect(lines()).toHaveLength(0);
		expect(text()).toContain("读取 diff");

		await act(async () => {
			resolve({
				git: true,
				files: [{ path: "b.ts", insertions: 1, deletions: 0, revertable: true, diff: "+only" }],
			} satisfies DiffPayload);
		});
		await settle();

		expect(lines()).toHaveLength(1);
		expect(text()).not.toContain("a.ts");
	});

	it("does not paint the answer for a file that was closed before it landed", async () => {
		let resolve: (value: DiffPayload) => void = () => {};
		console_.loadDiff.mockReturnValue(
			new Promise<DiffPayload>((settle) => {
				resolve = settle;
			}),
		);
		await mount("a.ts");

		await render(null);
		await act(async () => {
			resolve(DIFF);
		});
		await settle();

		expect(dialog()).toBeNull();

		// Reopen the same file with a slow answer: if the late one had been kept, it would be
		// drawn at once and the reader would be looking at a diff that was never asked for now.
		console_.loadDiff.mockReturnValue(new Promise<DiffPayload>(() => {}));
		await render("a.ts");

		expect(lines()).toHaveLength(0);
		expect(text()).toContain("读取 diff");
	});
});

describe("a late answer", () => {
	it("does not land under another file's title", async () => {
		let resolveA: (value: DiffPayload) => void = () => {};
		console_.loadDiff.mockReturnValue(
			new Promise<DiffPayload>((settle) => {
				resolveA = settle;
			}),
		);
		await mount("a.ts");

		// The reader gives up on the slow one and asks for a different file.
		await render(null);
		console_.loadDiff.mockReturnValue(new Promise<DiffPayload>(() => {}));
		await render("b.ts");

		await act(async () => {
			resolveA(DIFF);
		});
		await settle();

		expect(text()).toContain("读取 diff");
		expect(lines()).toHaveLength(0);
	});
});

describe("closing", () => {
	it("closes from the footer button", async () => {
		await mount("a.ts");
		const footer = dialog()?.querySelector<HTMLButtonElement>("[class*='_footer_'] button");

		await act(async () => {
			footer?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
		});

		expect(onClose).toHaveBeenCalled();
	});

	it("closes on Escape, which the dialog keeps for itself", async () => {
		await mount("a.ts");

		await act(async () => {
			dialog()?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
		});

		expect(onClose).toHaveBeenCalled();
	});
});
