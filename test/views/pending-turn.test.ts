/**
 * @vitest-environment jsdom
 *
 * The card that holds the gap between a send and the turn's first frame.
 *
 * Two claims matter: the numbers are honest (they start when the card does and they keep
 * counting), and only the sentence is announced — a live region that carries a counter updating
 * four times a second reads the same sentence out four times a second.
 */

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PendingTurn } from "../../web/src/features/stream/turn/PendingTurn.tsx";
import { stubLayoutApis } from "../dom-stubs.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
stubLayoutApis();

let root: ReturnType<typeof createRoot> | null = null;
let container: HTMLDivElement | null = null;

async function mount(index = 7): Promise<void> {
	container = document.createElement("div");
	document.body.append(container);
	root = createRoot(container);
	await act(async () => {
		root?.render(createElement(PendingTurn, { index }));
	});
}

/** Advances the card's quarter-second tick. */
async function tick(ms: number): Promise<void> {
	await act(async () => {
		await vi.advanceTimersByTimeAsync(ms);
	});
}

const text = (): string => (container?.textContent ?? "").replace(/\s+/g, " ");

const elapsed = (): string => {
	const element = document.querySelector<HTMLElement>("[class*='_elapsed_']");
	return element?.textContent ?? "";
};

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime(0);
});

afterEach(() => {
	act(() => root?.unmount());
	root = null;
	container?.remove();
	container = null;
	vi.useRealTimers();
});

describe("what it says", () => {
	it("names the turn number it will become", async () => {
		await mount(7);

		expect(text()).toContain("#7");
		expect(text()).toContain("正在准备这一轮");
	});

	it("starts the count at zero, not at whatever the clock was", async () => {
		await mount();

		expect(elapsed()).toBe("0.0s");
	});

	it("counts in tenths, so a short wait still moves", async () => {
		await mount();

		await tick(250);
		expect(elapsed()).toBe("0.3s");

		await tick(750);
		expect(elapsed()).toBe("1.0s");
	});

	it("drops the tenth once a wait is long enough for it to be noise", async () => {
		await mount();

		await tick(11_000);

		// Ten seconds in, "11s" is the reading; "11.0s" is three characters of nothing.
		expect(elapsed()).toBe("11s");
	});
});

describe("what a screen reader hears", () => {
	it("announces the sentence once, in a status region", async () => {
		await mount();

		const status = container?.querySelector("[role='status']");
		expect(status).not.toBeNull();
		expect(status?.textContent).toContain("正在准备这一轮");
	});

	it("keeps the counter out of the announcement", async () => {
		await mount();

		const counter = document.querySelector<HTMLElement>("[class*='_elapsed_']");
		// Not hidden visually: the seconds are what says the console has not hung. Only the
		// live region is kept off them.
		expect(counter?.getAttribute("aria-hidden")).toBe("true");
	});
});

describe("while it is on screen", () => {
	it("hands its interval back when the first frame replaces it", async () => {
		const setInterval = vi.spyOn(window, "setInterval");
		const clearInterval = vi.spyOn(window, "clearInterval");
		await mount();
		await tick(250);
		expect(elapsed()).toBe("0.3s");
		const id = setInterval.mock.results[0]?.value;

		act(() => root?.unmount());
		root = null;

		// The tick is a timer on the window, so unmounting the card is what has to take it
		// down; a counter that keeps writing into a reused tree is a stale number.
		expect(clearInterval).toHaveBeenCalledWith(id);
		await act(async () => {
			await vi.advanceTimersByTimeAsync(1000);
		});
		expect(document.querySelector("[class*='_elapsed_']")).toBeNull();
	});
});
