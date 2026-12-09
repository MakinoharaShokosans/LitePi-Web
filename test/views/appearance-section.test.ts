/**
 * @vitest-environment jsdom
 *
 * 外观: two looks, the browser's own, and the system preferences it only reads.
 *
 * The rules worth a test are the ones a reader would notice if they broke: exactly one card is
 * pressed, picking the other one flips the theme once (not twice), and the "system says" rows
 * follow `matchMedia` instead of describing it in prose.
 */

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppearanceSection } from "../../web/src/features/settings/AppearanceSection.tsx";
import { stubLayoutApis } from "../dom-stubs.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
stubLayoutApis();

const console_ = vi.hoisted(() => ({
	state: { theme: "light" as "light" | "dark" },
	toggleTheme: vi.fn(),
}));

vi.mock("../../web/src/state/console-store.tsx", () => ({ useConsole: () => console_ }));

let root: ReturnType<typeof createRoot> | null = null;
let container: HTMLDivElement | null = null;
/** The answers `matchMedia` gives, by query. */
let answers: Record<string, boolean> = {};
let listeners: Array<{ query: string; run: (matches: boolean) => void }> = [];

async function mount(): Promise<void> {
	container = document.createElement("div");
	document.body.append(container);
	root = createRoot(container);
	await act(async () => {
		root?.render(createElement(AppearanceSection));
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

const cards = (): HTMLButtonElement[] =>
	[...document.querySelectorAll<HTMLButtonElement>("button[aria-pressed]")];

const text = (): string => (container?.textContent ?? "").replace(/\s+/g, " ");

async function click(element: Element): Promise<void> {
	await act(async () => {
		element.dispatchEvent(new MouseEvent("click", { bubbles: true }));
	});
	await settle();
}

beforeEach(() => {
	vi.clearAllMocks();
	console_.state.theme = "light";
	answers = {};
	listeners = [];
	window.matchMedia = vi.fn((query: string) => {
		const list = {
			matches: answers[query] ?? false,
			media: query,
			addEventListener: (_: string, run: (event: { matches: boolean }) => void) => {
				listeners.push({ query, run: (matches) => run({ matches }) });
			},
			removeEventListener: () => undefined,
		};
		return list as unknown as MediaQueryList;
	}) as unknown as typeof window.matchMedia;
});

afterEach(() => {
	act(() => root?.unmount());
	root = null;
	container?.remove();
	container = null;
});

describe("the two looks", () => {
	it("presses exactly one card, the one in use", async () => {
		await mount();

		expect(cards().map((card) => card.getAttribute("aria-pressed"))).toEqual(["true", "false"]);
		expect(cards()[0]?.textContent).toContain("纸面浅色");
		expect(cards()[0]?.textContent).toContain("当前");
	});

	it("flips the theme once when the other card is picked", async () => {
		await mount();
		await click(cards()[1] as Element);

		// The card knows which way it points; toggling on every click would flip it back.
		expect(console_.toggleTheme).toHaveBeenCalledTimes(1);
	});

	it("does not toggle when the card already in use is picked again", async () => {
		await mount();
		await click(cards()[0] as Element);

		expect(console_.toggleTheme).not.toHaveBeenCalled();
	});

	it("says the choice is this browser's, not the system's", async () => {
		await mount();
		expect(text()).toContain("跟随系统");
		expect(text()).toContain("手动");
	});
});

describe("the system preferences it only reads", () => {
	it("reports reduced motion when the system asks for it", async () => {
		answers["(prefers-reduced-motion: reduce)"] = true;
		await mount();

		expect(text()).toContain("已开启");
	});

	it("follows the system when it changes while the pane is open", async () => {
		await mount();
		expect(text()).toContain("未开启");

		await act(async () => {
			for (const listener of listeners) listener.run(true);
		});
		await settle();

		expect(text()).toContain("已开启");
	});

	it("reports the system's own colour scheme without adopting it", async () => {
		answers["(prefers-color-scheme: dark)"] = true;
		await mount();

		// The page stays light: the system answer is shown, not obeyed.
		expect(text()).toContain("深色");
		expect(cards()[0]?.getAttribute("aria-pressed")).toBe("true");
	});
});
