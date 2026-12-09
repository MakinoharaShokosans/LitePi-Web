/**
 * Coalesces bridge events into one dispatch per animation frame. A token stream arrives
 * faster than the screen refreshes, and one render per event repaints panels a delta
 * cannot change. Arrival order is preserved; a hidden tab falls back to a timer so a
 * background run still advances state while nothing is painted.
 */

import type { PiEvent } from "../../api/types.ts";

/** Runs a callback before the next paint, or on a timer while the page is hidden. */
export interface FrameScheduler {
	schedule: (callback: () => void) => void;
}

/** A hidden tab paints nothing, so the only job left is keeping state moving. */
const HIDDEN_TAB_DELAY_MS = 250;

export const animationFrameScheduler: FrameScheduler = {
	schedule: (callback) => {
		if (document.hidden) {
			window.setTimeout(callback, HIDDEN_TAB_DELAY_MS);
			return;
		}
		window.requestAnimationFrame(() => callback());
	},
};

export interface EventBatcher {
	/** Queues one event; the queued batch is applied in one dispatch before the next paint. */
	push: (event: PiEvent) => void;
	/**
	 * Applies queued events now, in order. Every action that is not the batch itself goes
	 * through it first, so a repaint from the bridge never lands ahead of a delta already
	 * in flight, and a transcript reset never inherits a stale tail.
	 */
	drain: () => void;
}

export function createEventBatcher(
	apply: (events: PiEvent[]) => void,
	scheduler: FrameScheduler = animationFrameScheduler,
): EventBatcher {
	let queued: PiEvent[] = [];
	let scheduled = false;

	const applyQueued = () => {
		if (queued.length === 0) return;
		const batch = queued;
		queued = [];
		apply(batch);
	};

	return {
		push: (event) => {
			queued.push(event);
			if (scheduled) return;
			scheduled = true;
			scheduler.schedule(() => {
				scheduled = false;
				applyQueued();
			});
		},
		drain: applyQueued,
	};
}
