/**
 * What the entrance is allowed to say, and when it stops saying it.
 *
 * The console cannot paint anything true before the first payload: what it draws instead is
 * "LINK LOST" and an empty sidebar over a bridge that had not answered yet. These cases pin the
 * two lines the frame reports, so neither can be drawn as done before it is.
 */

import { describe, expect, it } from "vitest";
import { bootPhase, HANDOVER_MS, liftNow, MAX_BOOT_MS, MIN_BOOT_MS } from "../web/src/features/auth/boot.ts";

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
		expect(liftNow({ phase: "ready", floorReached: false, ceilingReached: false })).toBe(false);
	});

	it("lifts once the payload has landed and the floor has passed", () => {
		expect(liftNow({ phase: "ready", floorReached: true, ceilingReached: false })).toBe(true);
	});

	it("lifts a bridge that never answered, ready or not", () => {
		// Otherwise a silent bridge keeps the console behind an animation forever.
		expect(liftNow({ phase: "bridge", floorReached: true, ceilingReached: true })).toBe(true);
		expect(liftNow({ phase: "session", floorReached: true, ceilingReached: true })).toBe(true);
	});

	it("keeps its floor under the frame and its ceiling over a bridge that never answers", () => {
		// Pinned as literals: these are product decisions, not arithmetic on each other.
		expect(MIN_BOOT_MS).toBe(520);
		expect(MAX_BOOT_MS).toBe(4000);
		expect(HANDOVER_MS).toBe(180);
		expect(MAX_BOOT_MS).toBeGreaterThan(MIN_BOOT_MS);
	});
});
