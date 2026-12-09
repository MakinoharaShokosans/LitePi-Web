/**
 * @vitest-environment jsdom
 *
 * The queue above the composer: a tray of cards, and the pile's depth is what a long queue has
 * to look like before a word of it is read.
 *
 * The component is prop-driven, so this drives it directly — the store's queue is tested
 * elsewhere, and what is checked here is the drawing and the four things a reader can do to a
 * queued prompt: read it, edit it, delete it, or send the lot.
 */

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueueStrip } from "../../web/src/features/stream/composer/QueueStrip.tsx";
import type { QueueItem } from "../../web/src/state/console-store.tsx";
import { stubLayoutApis } from "../dom-stubs.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
stubLayoutApis();

function item(id: string, text: string, mode: "steer" | "followUp" = "followUp"): QueueItem {
	return { id, text, mode, at: 0 } as QueueItem;
}

const ITEMS: QueueItem[] = [
	item("a", "第二条：越叠越多"),
	item("b", "第三条：最旧的在后面"),
	item("c", "第四条：最新在前面"),
];

let root: ReturnType<typeof createRoot> | null = null;
let container: HTMLDivElement | null = null;

interface Handlers {
	onModeChange: ReturnType<typeof vi.fn<(mode: "steer" | "followUp") => void>>;
	onRemove: ReturnType<typeof vi.fn<(id: string) => void>>;
	onUpdate: ReturnType<typeof vi.fn<(id: string, text: string) => void>>;
	onClear: ReturnType<typeof vi.fn<() => void>>;
	onFlush: ReturnType<typeof vi.fn<() => void>>;
}

let handlers: Handlers;

function makeHandlers(): Handlers {
	return {
		onModeChange: vi.fn<(mode: "steer" | "followUp") => void>(),
		onRemove: vi.fn<(id: string) => void>(),
		onUpdate: vi.fn<(id: string, text: string) => void>(),
		onClear: vi.fn<() => void>(),
		onFlush: vi.fn<() => void>(),
	};
}

async function mount(props: {
	items?: QueueItem[];
	running?: boolean;
	mode?: "steer" | "followUp";
}): Promise<void> {
	container = document.createElement("div");
	document.body.append(container);
	root = createRoot(container);
	await act(async () => {
		root?.render(
			createElement(QueueStrip, {
				items: props.items ?? ITEMS,
				running: props.running ?? true,
				mode: props.mode ?? "followUp",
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

const cards = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>("[class*='_card_']")];

const texts = (): HTMLButtonElement[] => [...document.querySelectorAll<HTMLButtonElement>("[class*='_itemText_']")];

const text = (): string => (container?.textContent ?? "").replace(/\s+/g, " ");

const depthOf = (card: HTMLElement): string => card.style.getPropertyValue("--depth");

async function click(element: Element | undefined): Promise<void> {
	await act(async () => {
		element?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
	});
	await settle();
}

async function typeInto(value: string): Promise<void> {
	const field = container?.querySelector<HTMLInputElement>("input");
	await act(async () => {
		const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
		if (field) {
			setter?.call(field, value);
			field.dispatchEvent(new Event("input", { bubbles: true }));
		}
	});
	await settle();
}

async function press(key: string): Promise<void> {
	const field = container?.querySelector<HTMLInputElement>("input");
	await act(async () => {
		field?.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
	});
	await settle();
}

beforeEach(() => {
	handlers = makeHandlers();
});

afterEach(() => {
	act(() => root?.unmount());
	root = null;
	container?.remove();
	container = null;
});

describe("when there is nothing to say", () => {
	it("draws nothing at all while idle with an empty queue", async () => {
		await mount({ items: [], running: false });

		expect(container?.childElementCount).toBe(0);
	});

	it("still draws the tray while a turn runs, because the mode is a choice", async () => {
		await mount({ items: [], running: true });

		expect(text()).toContain("回合运行中，回车");
		expect(cards()).toHaveLength(0);
	});
});

describe("the deck", () => {
	it("draws one card per queued prompt, oldest first", async () => {
		await mount({});

		expect(cards()).toHaveLength(3);
		expect(texts().map((element) => element.textContent)).toEqual([
			"第二条：越叠越多",
			"第三条：最旧的在后面",
			"第四条：最新在前面",
		]);
	});

	it("numbers the cards the way they will be sent", async () => {
		await mount({});

		expect(text()).toContain("第 1 条");
		expect(text()).toContain("第 3 条");
	});

	it("puts the newest card at the front of the pile and steps the rest back", async () => {
		await mount({});

		// Depth is what the stylesheet reads for the staircase: 0 is the newest.
		expect(cards().map(depthOf)).toEqual(["2", "1", "0"]);
	});

	it("stops deepening the pile, so a long queue keeps its sliver of each card", async () => {
		await mount({
			items: [item("a", "一"), item("b", "二"), item("c", "三"), item("d", "四"), item("e", "五")],
		});

		// Five cards, four steps: past the deepest step the cards share it rather than vanish.
		expect(cards().map(depthOf)).toEqual(["3", "3", "2", "1", "0"]);
	});

	it("says how many are waiting", async () => {
		await mount({});

		expect(text()).toContain("本轮结束后发送");
		expect(text()).toContain("3 条");
	});

	it("marks the mode of each card, because a steer cannot be taken back", async () => {
		await mount({ items: [item("a", "插一句", "steer"), item("b", "等一等", "followUp")] });

		const modes = [...document.querySelectorAll<HTMLElement>("[class*='_itemMode_']")];
		expect(modes.map((element) => element.textContent)).toEqual(["立即插入", "等本轮结束"]);
		expect(modes[0]?.dataset.mode).toBe("steer");
	});
});

describe("the mode choice", () => {
	it("warns that 立即插入 cannot be taken back", async () => {
		await mount({ mode: "steer" });

		expect(text()).toContain("立即插入不可撤回");
	});

	it("says nothing of the sort for 等本轮结束", async () => {
		await mount({ mode: "followUp" });

		expect(text()).not.toContain("不可撤回");
	});

	it("hands the chosen mode back instead of keeping it", async () => {
		await mount({ mode: "followUp" });
		const [steer] = [...document.querySelectorAll<HTMLButtonElement>("button")].filter(
			(element) => element.textContent?.trim() === "立即插入",
		);
		await click(steer);

		expect(handlers.onModeChange).toHaveBeenCalledWith("steer");
	});
});

describe("editing a queued prompt", () => {
	it("opens the row's own text in a field", async () => {
		await mount({});
		await click(texts()[1]);

		const field = container?.querySelector<HTMLInputElement>("input");
		expect(field?.value).toBe("第三条：最旧的在后面");
	});

	it("saves the trimmed text against that row's id", async () => {
		await mount({});
		await click(texts()[1]);
		await typeInto("  改过的第三条  ");
		await press("Enter");

		expect(handlers.onUpdate).toHaveBeenCalledWith("b", "改过的第三条");
		// The field closes, because the row is a card again.
		expect(container?.querySelector("input")).toBeNull();
	});

	it("refuses to save an emptied row, and closes it", async () => {
		await mount({});
		await click(texts()[0]);
		await typeInto("   ");
		await press("Enter");

		// A blank prompt is not a prompt; the queued text it had is not overwritten with it.
		expect(handlers.onUpdate).not.toHaveBeenCalled();
		expect(container?.querySelector("input")).toBeNull();
	});

	it("gives up on Escape without touching the queued text", async () => {
		await mount({});
		await click(texts()[0]);
		await typeInto("写了一半");
		await press("Escape");

		expect(handlers.onUpdate).not.toHaveBeenCalled();
		expect(container?.querySelector("input")).toBeNull();
		expect(text()).toContain("第二条：越叠越多");
	});
});

describe("the row's own buttons", () => {
	it("deletes the row it belongs to, named by its position", async () => {
		await mount({});
		const remove = container?.querySelector<HTMLButtonElement>("button[aria-label='删除第 2 条排队消息']");
		expect(remove).not.toBeNull();
		await click(remove as Element);

		expect(handlers.onRemove).toHaveBeenCalledWith("b");
	});

	it("sends the whole queue only when the turn is over", async () => {
		await mount({ running: true });
		const flush = [...container!.querySelectorAll<HTMLButtonElement>("button")].find(
			(element) => element.textContent?.trim() === "全部发送",
		);
		expect(flush?.disabled).toBe(true);

		await mount({ running: false });
		const idle = [...container!.querySelectorAll<HTMLButtonElement>("button")].find(
			(element) => element.textContent?.trim() === "全部发送",
		);
		expect(idle?.disabled).toBe(false);
		await click(idle);
		expect(handlers.onFlush).toHaveBeenCalled();
	});

	it("clears the queue and says how much it clears", async () => {
		await mount({});
		const clear = [...container!.querySelectorAll<HTMLButtonElement>("button")].find((element) =>
			(element.textContent ?? "").includes("清空 3"),
		);
		await click(clear);

		expect(handlers.onClear).toHaveBeenCalled();
	});
});

describe("a prompt too long for a card", () => {
	it("cuts it at 96 characters of its first line", async () => {
		await mount({ items: [item("a", "第一条短句\n第二行不显示"), item("b", `${"长".repeat(120)}`) ] });

		// The first line is what a card shows: a queued prompt is read as a reminder, not in full.
		expect(text()).toContain("第一条短句");
		expect(text()).not.toContain("第二行不显示");
		expect(text()).toContain(`${"长".repeat(96)}…`);
	});
});
