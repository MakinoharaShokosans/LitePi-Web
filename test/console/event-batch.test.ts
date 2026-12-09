/**
 * @vitest-environment jsdom
 *
 * The frame-coalescing event queue: a token stream arrives faster than the screen
 * refreshes, so queued events are applied in one dispatch per frame, in arrival order,
 * and any other action first drains what is pending.
 */

import { describe, expect, it, vi } from "vitest";
import type { PiEvent } from "../../web/src/api/types.ts";
import { animationFrameScheduler, createEventBatcher, type FrameScheduler } from "../../web/src/state/store/event-batch.ts";

/** Collects the callbacks the batcher asks for, so a test decides when the frame runs. */
function manualScheduler(): FrameScheduler & { runFrame: () => void; pending: () => number } {
	const callbacks: Array<() => void> = [];
	return {
		schedule: (callback) => {
			callbacks.push(callback);
		},
		runFrame: () => {
			const batch = callbacks.splice(0);
			for (const callback of batch) callback();
		},
		pending: () => callbacks.length,
	};
}

function recorder(): { applied: PiEvent[][]; apply: (events: PiEvent[]) => void } {
	const applied: PiEvent[][] = [];
	return { applied, apply: (events) => applied.push(events) };
}

const agentStart: PiEvent = { type: "agent_start" };
const settled: PiEvent = { type: "agent_settled", aborted: false };

describe("batching", () => {
	it("applies everything queued in one call, in arrival order", () => {
		const scheduler = manualScheduler();
		const { applied, apply } = recorder();
		const batcher = createEventBatcher(apply, scheduler);

		batcher.push(agentStart);
		batcher.push(settled);
		expect(applied).toHaveLength(0);

		scheduler.runFrame();
		expect(applied).toEqual([[agentStart, settled]]);
	});

	it("asks for one frame no matter how many events arrive", () => {
		const scheduler = manualScheduler();
		const batcher = createEventBatcher(() => undefined, scheduler);

		for (let i = 0; i < 50; i++) batcher.push(agentStart);
		expect(scheduler.pending()).toBe(1);

		scheduler.runFrame();
		for (let i = 0; i < 5; i++) batcher.push(agentStart);
		expect(scheduler.pending()).toBe(1);
	});

	it("does nothing on a frame that has no events", () => {
		const scheduler = manualScheduler();
		const { applied } = recorder();
		createEventBatcher(() => undefined, scheduler);

		scheduler.runFrame();
		expect(applied).toHaveLength(0);
	});

	it("drains on demand, and the queued frame then has nothing left to apply", () => {
		const scheduler = manualScheduler();
		const { applied, apply } = recorder();
		const batcher = createEventBatcher(apply, scheduler);

		batcher.push(agentStart);
		batcher.drain();
		expect(applied).toEqual([[agentStart]]);

		scheduler.runFrame();
		expect(applied).toEqual([[agentStart]]);
	});

	it("keeps events pushed after a drain for the next frame", () => {
		const scheduler = manualScheduler();
		const { applied, apply } = recorder();
		const batcher = createEventBatcher(apply, scheduler);

		batcher.push(agentStart);
		batcher.drain();
		batcher.push(settled);
		expect(applied).toEqual([[agentStart]]);

		scheduler.runFrame();
		expect(applied).toEqual([[agentStart], [settled]]);
	});

	it("drains an empty queue silently", () => {
		const { applied, apply } = recorder();
		createEventBatcher(apply, manualScheduler()).drain();
		expect(applied).toEqual([]);
	});
});

describe("the default scheduler", () => {
	it("uses an animation frame while the page is visible", () => {
		const frames: string[] = [];
		const originalRequest = window.requestAnimationFrame;
		window.requestAnimationFrame = (callback) => {
			frames.push("frame");
			callback(0);
			return 0;
		};

		animationFrameScheduler.schedule(() => frames.push("ran"));
		window.requestAnimationFrame = originalRequest;
		expect(frames).toEqual(["frame", "ran"]);
	});

	it("falls back to a timer while the page is hidden, so a background run still advances", () => {
		const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
		const timers: Array<() => void> = [];
		const originalSetTimeout = window.setTimeout;
		window.setTimeout = ((callback: () => void) => {
			timers.push(callback);
			return 0;
		}) as typeof window.setTimeout;

		animationFrameScheduler.schedule(() => undefined);
		window.setTimeout = originalSetTimeout;
		hidden.mockRestore();

		expect(timers).toHaveLength(1);
	});
});
