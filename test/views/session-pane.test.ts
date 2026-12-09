/**
 * @vitest-environment jsdom
 *
 * 会话: the switches that change the painted session's process without writing a file.
 *
 * Each one is a runtime command — pi forgets it when that process ends — so the pane's job is
 * to send the right command for the right row, and to say nothing at all when there is no
 * session to switch.
 */

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SessionPane } from "../../web/src/features/settings/panes/SessionPane.tsx";
import { stubLayoutApis } from "../dom-stubs.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
stubLayoutApis();

function session(overrides: Record<string, unknown> = {}): Record<string, unknown> {
	return {
		sessionId: "s1",
		sessionFile: "/work/a.jsonl",
		thinkingLevel: "off",
		isStreaming: false,
		isCompacting: false,
		autoCompactionEnabled: true,
		messageCount: 0,
		pendingMessageCount: 0,
		steeringMode: "one-at-a-time",
		followUpMode: "one-at-a-time",
		...overrides,
	};
}

const console_ = vi.hoisted(() => ({
	state: { session: null as Record<string, unknown> | null },
	setAutoCompaction: vi.fn(async () => undefined),
	setSteeringMode: vi.fn(async () => undefined),
	setFollowUpMode: vi.fn(async () => undefined),
}));

vi.mock("../../web/src/state/console-store.tsx", () => ({ useConsole: () => console_ }));

let root: ReturnType<typeof createRoot> | null = null;
let container: HTMLDivElement | null = null;

async function mount(): Promise<void> {
	container = document.createElement("div");
	document.body.append(container);
	root = createRoot(container);
	await act(async () => {
		root?.render(createElement(SessionPane));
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

const text = (): string => (container?.textContent ?? "").replace(/\s+/g, " ");

/** The row a label belongs to: the pane draws each setting as a label plus a control. */
function row(label: string): HTMLElement {
	const element = [...document.querySelectorAll<HTMLElement>("*")].find(
		(candidate) => candidate.children.length === 0 && candidate.textContent === label,
	);
	const found = element?.closest<HTMLElement>("div[class*='_row_']");
	if (found === null || found === undefined) throw new Error(`no row for ${label}`);
	return found;
}

async function click(element: Element | null | undefined): Promise<void> {
	if (element === null || element === undefined) throw new Error("nothing to click");
	await act(async () => {
		element.dispatchEvent(new MouseEvent("click", { bubbles: true }));
	});
	await settle();
}

const button = (label: string, name: string): HTMLButtonElement | undefined =>
	[...row(label).querySelectorAll<HTMLButtonElement>("button")].find(
		(candidate) => candidate.textContent === name,
	);

beforeEach(() => {
	vi.clearAllMocks();
	console_.state.session = session();
});

afterEach(() => {
	act(() => root?.unmount());
	root = null;
	container?.remove();
	container = null;
});

describe("with no session", () => {
	it("says why every switch is missing", async () => {
		console_.state.session = null;
		await mount();

		expect(text()).toContain("没有正在查看的会话");
		expect(document.querySelector("button[role='switch'], button[aria-pressed]")).toBeNull();
	});
});

describe("automatic compaction", () => {
	it("shows what the session reports", async () => {
		console_.state.session = session({ autoCompactionEnabled: false });
		await mount();

		const toggle = row("自动压缩").querySelector<HTMLElement>("[role='switch']");
		expect(toggle?.getAttribute("aria-checked")).toBe("false");
	});

	it("sends the switch pi will actually see", async () => {
		await mount();
		await click(row("自动压缩").querySelector("[role='switch']"));

		expect(console_.setAutoCompaction).toHaveBeenCalledWith(false);
	});
});

describe("the two queue modes", () => {
	it("sends each row to its own command", async () => {
		await mount();
		await click(button("插话（steering）", "全部"));
		await click(button("跟进（follow-up）", "全部"));

		// Two rows, two commands: one switch for both would silently change the other.
		expect(console_.setSteeringMode).toHaveBeenCalledWith("all");
		expect(console_.setFollowUpMode).toHaveBeenCalledWith("all");
	});

	it("marks each row's own mode, not the other row's", async () => {
		// The two modes differ, so a row reading the wrong field cannot pass by coincidence.
		console_.state.session = session({ steeringMode: "all", followUpMode: "one-at-a-time" });
		await mount();

		expect(button("插话（steering）", "全部")?.getAttribute("aria-pressed")).toBe("true");
		expect(button("插话（steering）", "一次一条")?.getAttribute("aria-pressed")).toBe("false");
		expect(button("跟进（follow-up）", "一次一条")?.getAttribute("aria-pressed")).toBe("true");
		expect(button("跟进（follow-up）", "全部")?.getAttribute("aria-pressed")).toBe("false");
	});

	it("re-sends the mode already in use, which pi answers with no change", async () => {
		await mount();
		await click(button("插话（steering）", "一次一条"));

		// The segment is a toggle, not a form field with a dirty state: it always reports the
		// answer it shows. The command is idempotent, so the second answer changes nothing.
		expect(console_.setSteeringMode).toHaveBeenCalledWith("one-at-a-time");
	});
});

describe("what the pane says about itself", () => {
	it("says these switches belong to the running process", async () => {
		await mount();
		expect(text()).toContain("只作用于当前进程");
	});
});
