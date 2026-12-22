/**
 * @vitest-environment jsdom
 *
 * The turn list's live state: whether the view follows the newest row, which turn is current,
 * and which dot the rail is hovering.
 *
 * These are the rules that make a growing transcript readable: a reader who scrolled up is not
 * dragged back down, a jump names the turn it landed on, and a session switch starts at the
 * bottom rather than wherever the last conversation was left. jsdom has no layout, so the
 * metrics a real browser would compute are supplied here — the arithmetic is the thing under
 * test, not the browser.
 */

import { act, createElement, useRef } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Turn } from "../../web/src/api/types.ts";
import { useTurnList, type TurnListState } from "../../web/src/features/stream/turn/useTurnList.ts";
import { newTurn } from "../../web/src/state/transcript/turns.ts";
import { stubLayoutApis } from "../dom-stubs.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
stubLayoutApis();

const VIEWPORT_HEIGHT = 300;
const CONTENT_HEIGHT = 1000;

/**
 * The viewport the hook is handed. jsdom reports every height as 0, so the three numbers a
 * scroll position is made of are defined here: without them nothing is ever "pinned".
 */
let scrollRequests: ScrollToOptions[] = [];

function viewport(): HTMLDivElement {
	const element = document.createElement("div");
	Object.defineProperty(element, "scrollTo", {
		value: (options: ScrollToOptions) => { scrollRequests.push(options); },
	});
	let top = 0;
	Object.defineProperty(element, "scrollHeight", { value: CONTENT_HEIGHT, configurable: true });
	Object.defineProperty(element, "clientHeight", { value: VIEWPORT_HEIGHT, configurable: true });
	Object.defineProperty(element, "scrollTop", {
		configurable: true,
		get: () => top,
		set: (value: number) => {
			top = value;
		},
	});
	return element;
}

/** Every mounted node reports the top it was given, so "nearest the viewport" is decidable. */
const tops = new Map<Element, number>();
const originalRect = Element.prototype.getBoundingClientRect;

const turn = (index: number): Turn => ({ ...newTurn(index, `第 ${index} 问`), status: "done" });

interface Harness {
	readonly api: () => TurnListState;
	readonly rerender: (turns: Turn[], running?: boolean, sessionFile?: string | null) => Promise<void>;
	readonly node: (turnId: string, top: number) => HTMLDivElement;
}

let root: ReturnType<typeof createRoot> | null = null;
let container: HTMLDivElement | null = null;

async function mount(
	turns: Turn[],
	running = false,
	sessionFile: string | null = "/sessions/s1.jsonl",
): Promise<Harness> {
	let latest: TurnListState | null = null;
	const vp = viewport();
	let initial = turns;
	let initialRunning = running;

	/** The hook needs the viewport ref before it can measure anything. */
	function List(): null {
		const vpRef = useRef<HTMLDivElement | null>(null);
		vpRef.current = vp;
		latest = useTurnList(initial, initialRunning, sessionFile);
		// The hook owns its own ref; the test hands it the measured element through this one.
		(latest as { scrollVpRef: { current: HTMLDivElement | null } }).scrollVpRef.current = vp;
		return null;
	}

	container = document.createElement("div");
	root = createRoot(container);
	await act(async () => {
		root?.render(createElement(List));
	});
	await act(async () => {
		await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
	});

	return {
		api: () => {
			if (latest === null) throw new Error("the hook never ran");
			return latest;
		},
		rerender: async (next, nextRunning = false, nextSession) => {
			initial = next;
			initialRunning = nextRunning;
			// The file is the argument the hook watches: it has to change *before* the render that
			// passes it, or the effect never sees a switch.
			if (nextSession !== undefined) sessionFile = nextSession;
			await act(async () => {
				root?.render(createElement(List));
			});
		},
		node: (turnId, top) => {
			const element = document.createElement("div");
			tops.set(element, top);
			latest?.turnRefs.current.set(turnId, element);
			return element;
		},
	};
}

/** Scrolls the viewport the way the browser would, and lets the listener run. */
async function scrollTo(harness: Harness, top: number): Promise<void> {
	const element = harness.api().scrollVpRef.current;
	if (element === null) throw new Error("no viewport");
	element.scrollTop = top;
	await act(async () => {
		element.dispatchEvent(new Event("scroll"));
	});
}

beforeEach(() => {
	// jsdom lays nothing out: the top of a node is whatever this test said it was.
	Element.prototype.getBoundingClientRect = function rect(): DOMRect {
		const top = tops.get(this) ?? 0;
		return { top, bottom: top + 100, left: 0, right: 0, width: 0, height: 100, x: 0, y: top, toJSON: () => ({}) } as DOMRect;
	};
});

afterEach(() => {
	act(() => root?.unmount());
	root = null;
	container = null;
	tops.clear();
	scrollRequests = [];
	Element.prototype.getBoundingClientRect = originalRect;
});

describe("following the newest row", () => {
	it("starts at the bottom, with nothing to follow", async () => {
		const harness = await mount([turn(1), turn(2)]);

		expect(harness.api().scrollVpRef.current?.scrollTop).toBe(CONTENT_HEIGHT);
		expect(harness.api().showJumpBottom).toBe(false);
	});

	it("scrolls smoothly to the bottom on request", async () => {
		const harness = await mount([turn(1), turn(2)]);
		await act(async () => harness.api().scrollToBottom());

		expect(scrollRequests.at(-1)).toEqual({ top: CONTENT_HEIGHT, behavior: "smooth" });
	});

	it("stops following once the reader scrolls up, and offers the way back", async () => {
		const harness = await mount([turn(1), turn(2), turn(3)]);
		await scrollTo(harness, 100);

		// 1000 - 100 - 300 = 600 away from the tail: the reader is reading, not watching.
		expect(harness.api().showJumpBottom).toBe(true);
	});

	it("keeps following while the reader is within a line of the tail", async () => {
		const harness = await mount([turn(1), turn(2), turn(3)]);
		// 1000 - 660 - 300 = 40 away, inside the 72px the rule allows for a row still growing.
		await scrollTo(harness, 660);

		expect(harness.api().showJumpBottom).toBe(false);
		expect(harness.api().activeTurnId).toBe("turn_3");
	});

	it("names the turn nearest the top of the viewport as the current one", async () => {
		const harness = await mount([turn(1), turn(2), turn(3)]);
		harness.node("turn_1", 0);
		harness.node("turn_2", 400);
		harness.node("turn_3", 900);
		// The viewport starts at the top of the page and the marker sits 28px into it: turn 1 is
		// the nearest, which is what the rail then highlights.
		await scrollTo(harness, 100);

		expect(harness.api().activeTurnId).toBe("turn_1");
	});

	it("pins to the bottom again when the reader asks for it", async () => {
		const harness = await mount([turn(1), turn(2)]);
		await scrollTo(harness, 0);
		expect(harness.api().showJumpBottom).toBe(true);

		await act(async () => {
			harness.api().scrollToBottom();
		});

		expect(harness.api().showJumpBottom).toBe(false);
		expect(harness.api().activeTurnId).toBe("turn_2");
	});
});

describe("jumping to a turn", () => {
	it("names the turn it jumped to and stops following", async () => {
		const harness = await mount([turn(1), turn(2), turn(3)]);
		harness.node("turn_1", 0);

		await act(async () => {
			harness.api().scrollToTurn("turn_1");
		});

		// A jump is the reader asking to read something above: re-pinning would undo it.
		expect(harness.api().activeTurnId).toBe("turn_1");
		expect(harness.api().showJumpBottom).toBe(true);
	});

	it("scrolls smoothly to a turn node inside the transcript viewport", async () => {
		const harness = await mount([turn(1), turn(2), turn(3)]);
		harness.node("turn_1", 120);

		await act(async () => harness.api().scrollToTurn("turn_1"));

		expect(scrollRequests.at(-1)).toEqual({ top: CONTENT_HEIGHT + 120, behavior: "smooth" });
	});

	it("does nothing for a turn that is not on screen", async () => {
		const harness = await mount([turn(1), turn(2)]);
		await act(async () => {
			harness.api().scrollToTurn("turn_9");
		});

		expect(harness.api().showJumpBottom).toBe(false);
		expect(harness.api().activeTurnId).toBeNull();
	});

	it("falls back to the newest turn when nothing is current", async () => {
		const harness = await mount([turn(1), turn(2)]);

		// The rail has to point somewhere: the newest turn is the one being watched.
		expect(harness.api().effectiveActiveId).toBe("turn_2");
	});
});

describe("a session switch", () => {
	it("starts at the bottom of the new conversation", async () => {
		const harness = await mount([turn(1), turn(2)], false, "/sessions/s1.jsonl");
		await scrollTo(harness, 0);
		expect(harness.api().showJumpBottom).toBe(true);

		await harness.rerender([turn(1), turn(2)], false, "/sessions/s2.jsonl");

		// Reading the tail is what the reader wants from a conversation they just opened.
		expect(harness.api().showJumpBottom).toBe(false);
		expect(harness.api().hoveredTurnId).toBeNull();
	});
});

describe("hovering the rail", () => {
	it("clears only the dot that is still the hovered one", async () => {
		const harness = await mount([turn(1), turn(2)]);
		await act(async () => {
			harness.api().hoverTurn("turn_1");
		});
		expect(harness.api().hoveredTurnId).toBe("turn_1");

		// A stale leave — the pointer already moved to another dot — must not clear that one.
		await act(async () => {
			harness.api().endHoverTurn("turn_2");
		});
		expect(harness.api().hoveredTurnId).toBe("turn_1");

		await act(async () => {
			harness.api().endHoverTurn("turn_1");
		});
		expect(harness.api().hoveredTurnId).toBeNull();
	});
});

describe("the clock", () => {
	it("moves while a run is on, so the elapsed label is not frozen", async () => {
		const harness = await mount([turn(1)], true);
		const before = harness.api().now;
		await act(async () => {
			await new Promise<void>((resolve) => window.setTimeout(resolve, 320));
		});

		expect(harness.api().now).toBeGreaterThan(before);
	});

	it("stands still when nothing is running", async () => {
		const harness = await mount([turn(1)], false);
		const before = harness.api().now;
		await act(async () => {
			await new Promise<void>((resolve) => window.setTimeout(resolve, 320));
		});

		// A label that ticks over a finished conversation is a label that lies.
		expect(harness.api().now).toBe(before);
	});
});
