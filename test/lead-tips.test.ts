/**
 * @vitest-environment jsdom
 *
 * The lead tips: a tag follows the pointer's target for a while, then lets go.
 *
 * A hint that never leaves is not a hint: with the pointer resting on a button whose click
 * opened a drawer, the tag used to hang over the panel until the mouse moved. The dwell
 * timer and the click are what end it, so both are pinned here.
 */

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GlobalLeadTipsProvider, useLeadTip } from "../web/src/primitives/GlobalLeadTips.tsx";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function Button() {
	const tip = useLeadTip("新建会话", "Ctrl+N");
	return createElement("button", { type: "button", ...tip }, "go");
}

let unmount: (() => void) | null = null;

function mount(): HTMLButtonElement {
	const host = document.createElement("div");
	document.body.append(host);
	const root = createRoot(host);
	act(() => {
		root.render(createElement(GlobalLeadTipsProvider, null, createElement(Button)));
	});
	const button = host.querySelector("button");
	if (button === null) throw new Error("the button did not paint");
	unmount = () => {
		act(() => root.unmount());
		host.remove();
	};
	return button;
}

/** The tip layer is the only portal text on the page, so the body is the observer. */
function tipText(): string | null {
	const layer = document.querySelector('[class*="layer"]');
	return layer === null ? null : layer.textContent;
}

function hover(button: HTMLButtonElement): void {
	act(() => {
		button.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
	});
}

afterEach(() => {
	unmount?.();
	unmount = null;
	vi.useRealTimers();
	document.body.innerHTML = "";
});

describe("a lead tip", () => {
	it("stays up on its own and goes away after the dwell budget", () => {
		vi.useFakeTimers();
		const button = mount();

		hover(button);
		expect(tipText()).toContain("新建会话");

		act(() => {
			vi.advanceTimersByTime(3499);
		});
		expect(tipText()).toContain("新建会话");

		act(() => {
			vi.advanceTimersByTime(1);
		});
		expect(tipText()).toBeNull();
	});

	it("goes away the moment the button it describes is clicked", () => {
		const button = mount();

		hover(button);
		expect(tipText()).toContain("新建会话");

		act(() => {
			button.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
		});
		expect(tipText()).toBeNull();
	});

	it("keeps the shortcut in the same tag", () => {
		const button = mount();
		hover(button);
		expect(tipText()).toContain("Ctrl+N");
	});
});
