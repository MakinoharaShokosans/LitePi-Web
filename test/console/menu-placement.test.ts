/**
 * Where a dropdown menu opens: which side of its trigger, and how tall.
 *
 * The reported bug was a 31-model list dropping up from a composer near the bottom of the
 * window: its top edge started a third of a screen above the viewport, so the first models
 * could not be clicked.
 */

import { describe, expect, it } from "vitest";
import { menuBoxFor } from "../../web/src/primitives/overlay/HingeDropdown.tsx";

const VIEWPORT = 640;

describe("menuBoxFor", () => {
	it("opens upward by default and caps the height instead of leaving the window", () => {
		const box = menuBoxFor({ top: 566, bottom: 594 }, VIEWPORT, true);

		expect(box.up).toBe(true);
		expect(box.maxHeight).toBe(420);
		expect(566 - box.maxHeight).toBeGreaterThan(0);
	});

	it("stays small enough to fit the room above a trigger with little space", () => {
		const box = menuBoxFor({ top: 200, bottom: 228 }, VIEWPORT, true);

		expect(box.up).toBe(true);
		expect(box.maxHeight).toBeLessThan(200);
		expect(200 - box.maxHeight).toBeGreaterThanOrEqual(0);
	});

	it("flips downward when the requested side cannot show a usable list", () => {
		const box = menuBoxFor({ top: 40, bottom: 68 }, VIEWPORT, true);

		expect(box.up).toBe(false);
		expect(box.maxHeight).toBeGreaterThan(420 - 1);
	});

	it("keeps the requested downward side when it fits", () => {
		const box = menuBoxFor({ top: 100, bottom: 128 }, VIEWPORT, false);

		expect(box.up).toBe(false);
	});

	it("flips upward for a downward menu with no room left below", () => {
		const box = menuBoxFor({ top: 560, bottom: 620 }, VIEWPORT, false);

		expect(box.up).toBe(true);
		expect(box.maxHeight).toBeGreaterThan(180);
	});
});
