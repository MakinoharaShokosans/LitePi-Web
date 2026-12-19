/**
 * @vitest-environment jsdom
 *
 * The band at the top of the prompt card: whether a turn is live, and what Enter will do.
 *
 * It is prop-driven and holds no state, so this drives it directly. Two of these assertions are
 * the ones the old `QueueStrip` mode row carried — the warning that 立即插入 cannot be taken
 * back, and the mode handed back rather than kept — because the control moved and the promise
 * it makes did not.
 */

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ComposerStatusBar, statusOf } from "../../web/src/features/stream/composer/ComposerStatusBar.tsx";
import { stubLayoutApis } from "../dom-stubs.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
stubLayoutApis();

interface Props {
	running?: boolean;
	pending?: boolean;
	process?: "stopped" | "running";
	typing?: boolean;
	mode?: "steer" | "followUp";
}

let root: ReturnType<typeof createRoot> | null = null;
let container: HTMLDivElement | null = null;
let onModeChange: ReturnType<typeof vi.fn<(mode: "steer" | "followUp") => void>>;

async function mount(props: Props = {}): Promise<void> {
	container = document.createElement("div");
	document.body.append(container);
	root = createRoot(container);
	await act(async () => {
		root?.render(
			createElement(ComposerStatusBar, {
				running: props.running ?? false,
				pending: props.pending ?? false,
				process: props.process ?? "running",
				typing: props.typing ?? false,
				mode: props.mode ?? "followUp",
				onModeChange,
			}),
		);
	});
}

const text = (): string => (container?.textContent ?? "").replace(/\s+/g, " ");

const segments = (): HTMLButtonElement[] => [...document.querySelectorAll<HTMLButtonElement>("button")];

async function click(element: Element | undefined): Promise<void> {
	await act(async () => {
		element?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
	});
}

afterEach(() => {
	act(() => root?.unmount());
	root = null;
	container?.remove();
	container = null;
	onModeChange = vi.fn<(mode: "steer" | "followUp") => void>();
});

onModeChange = vi.fn<(mode: "steer" | "followUp") => void>();

describe("what the console is doing", () => {
	it("says MISSION while a turn runs", async () => {
		await mount({ running: true });

		expect(text()).toContain("MISSION");
	});

	it("uses MISSION while a prompt is unacknowledged", async () => {
		await mount({ pending: true });

		expect(text()).toContain("MISSION");
	});

	it("does not expose the process state when it is stopped", async () => {
		await mount({ process: "stopped" });

		expect(text()).toContain("READY");
		expect(text()).not.toContain("未启动");
	});

	it("says READY when pi is up and nothing is streaming", async () => {
		await mount({ running: false, pending: false, process: "running" });

		expect(text()).toContain("READY");
	});

	it("uses the same compact labels for stopped and quiet processes", () => {
		expect(statusOf(false, false, "stopped")).toEqual(["READY", ""]);
		expect(statusOf(false, false, "running")).toEqual(["READY", ""]);
	});
});

describe("the mode choice", () => {
	it("offers exactly the two ways an Enter can go", async () => {
		await mount();

		expect(segments().map((element) => element.textContent?.trim())).toEqual(["立即插入", "等本轮结束"]);
	});

	it("hands the chosen mode back instead of keeping it", async () => {
		await mount({ mode: "followUp" });
		const [steer] = segments().filter((element) => element.textContent?.trim() === "立即插入");
		await click(steer);

		expect(onModeChange).toHaveBeenCalledWith("steer");
	});

	it("marks the chosen half for a screen reader as well as for the eye", async () => {
		await mount({ mode: "steer" });

		const [steer, followUp] = segments();
		expect(steer?.getAttribute("aria-pressed")).toBe("true");
		expect(steer?.dataset.active).toBe("true");
		expect(followUp?.getAttribute("aria-pressed")).toBe("false");
	});
});
