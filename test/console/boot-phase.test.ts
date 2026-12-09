/**
 * What the entrance is allowed to say, and when it stops saying it.
 *
 * The console cannot paint anything true before the first payload: what it draws instead is
 * "LINK LOST" and an empty sidebar over a bridge that had not answered yet. These cases pin the
 * two lines the frame reports, so neither can be drawn as done before it is — and pin that
 * nothing but a payload ends the wait.
 */

import { describe, expect, it } from "vitest";
import {
	bootPhase,
	HANDOVER_MS,
	liftNow,
	MIN_BOOT_MS,
	readout,
	SLOW_WAIT_MS,
} from "../../web/src/features/auth/boot.ts";

describe("the readout", () => {
	it("marks the line it is reading, and only that one", () => {
		expect(readout("bridge", "bridge")).toEqual({ done: false, mark: "reading" });
		expect(readout("session", "bridge")).toEqual({ done: false, mark: "pending" });
		expect(readout("bridge", "session")).toEqual({ done: true, mark: "done" });
		expect(readout("session", "session")).toEqual({ done: false, mark: "reading" });
		expect(readout("session", "ready")).toEqual({ done: true, mark: "done" });
	});
});

describe("the boot phase", () => {
	it("asks the bridge first", () => {
		expect(bootPhase({ authKnown: false, paintedOnce: false })).toBe("bridge");
	});

	it("waits for the payload that carries the transcript", () => {
		// `authKnown` alone is not a conversation: the session line stays up until the payload,
		// and the transcript rides inside that payload rather than in a second request.
		expect(bootPhase({ authKnown: true, paintedOnce: false })).toBe("session");
	});

	it("is ready once something was painted", () => {
		expect(bootPhase({ authKnown: true, paintedOnce: true })).toBe("ready");
	});

	it("does not lift on a payload that arrived before the frame finished drawing", () => {
		expect(liftNow({ phase: "ready", floorReached: false })).toBe(false);
	});

	it("lifts once the payload has landed and the floor has passed", () => {
		expect(liftNow({ phase: "ready", floorReached: true })).toBe(true);
	});

	it("does not lift without a payload, however long the wait", () => {
		// No ceiling: the entrance is the honest screen until data arrives. What ends a
		// bridge-less wait is the demo probe settling (a payload of its own), and what ends an
		// unanswered one is the reader's click, not a timer on the frame.
		expect(liftNow({ phase: "bridge", floorReached: true })).toBe(false);
		expect(liftNow({ phase: "session", floorReached: true })).toBe(false);
	});

	it("keeps its floor under the frame and a hand-over long enough to read", () => {
		// Pinned as literals: these are product decisions, not arithmetic on each other.
		expect(MIN_BOOT_MS).toBe(380);
		expect(HANDOVER_MS).toBe(300);
		expect(SLOW_WAIT_MS).toBe(12_000);
		expect(SLOW_WAIT_MS).toBeGreaterThan(MIN_BOOT_MS);
		expect(HANDOVER_MS).toBeLessThan(MIN_BOOT_MS);
	});
});
