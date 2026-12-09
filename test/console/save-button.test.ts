/**
 * Which face the save button shows, and in what order those faces win. The point of
 * `saveStateOf` is that a caller can hand it every flag the dialog has, in any
 * combination, and the button still shows exactly one thing.
 */

import { describe, expect, it } from "vitest";
import { saveStateOf } from "../../web/src/primitives/forms/SaveButton.tsx";

describe("saveStateOf", () => {
	it("is clean when there is nothing to write", () => {
		expect(saveStateOf({ dirty: false })).toBe("clean");
	});

	it("is dirty when the draft differs from what is on disk", () => {
		expect(saveStateOf({ dirty: true })).toBe("dirty");
	});

	it("is busy while the write is in flight", () => {
		expect(saveStateOf({ dirty: true, busy: true })).toBe("busy");
	});

	it("is saved while the check is still on screen", () => {
		expect(saveStateOf({ dirty: false, saved: true })).toBe("saved");
	});

	it("shows the check even when the dirty flag lags a frame behind the write", () => {
		expect(saveStateOf({ dirty: true, saved: true })).toBe("saved");
	});

	it("lets a new write take over from a check that is still up", () => {
		expect(saveStateOf({ dirty: true, busy: true, saved: true })).toBe("busy");
	});

	it("lets disabled win over every face it is asked to hide", () => {
		expect(saveStateOf({ dirty: true, busy: true, saved: true, disabled: true })).toBe("disabled");
	});

	it("is disabled even with nothing to write and nothing happening", () => {
		expect(saveStateOf({ dirty: false, disabled: true })).toBe("disabled");
	});

	it("reads an omitted busy, saved or disabled flag as false", () => {
		// Only `dirty` is required, so the other three must default rather than become
		// `undefined` truthiness accidents.
		expect(saveStateOf({ dirty: true })).toBe("dirty");
		expect(saveStateOf({ dirty: false })).toBe("clean");
	});
});
