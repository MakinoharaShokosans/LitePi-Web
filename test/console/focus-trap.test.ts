/**
 * @vitest-environment jsdom
 *
 * Tab inside a modal: which elements it can reach, and where it wraps instead of leaving
 * the dialog for the page behind it.
 */

import { describe, expect, it } from "vitest";
import { focusableIn, tabBackwardTarget, tabForwardTarget } from "../../web/src/primitives/overlay/focus-trap.ts";

/** A dialog whose `name` attributes say what they are. */
function dialog(html: string): HTMLElement {
	const root = document.createElement("div");
	// Parsed as a fragment rather than assigned to `innerHTML`: same tree, without handing a
	// parser sink to a helper whose callers pass markup as a string.
	root.append(document.createRange().createContextualFragment(html));
	document.body.append(root);
	return root;
}

describe("focusableIn", () => {
	it("lists what a dialog can hand focus to, in document order", () => {
		const root = dialog(
			'<button>close</button><input name="id"><a href="#x">link</a><select></select><textarea></textarea><div tabindex="0">box</div>',
		);
		expect(focusableIn(root).map((element) => element.tagName)).toEqual([
			"BUTTON",
			"INPUT",
			"A",
			"SELECT",
			"TEXTAREA",
			"DIV",
		]);
	});

	it("skips a disabled control and a tabindex=-1 container", () => {
		const root = dialog('<button disabled>no</button><input disabled><div tabindex="-1">dialog</div><button>yes</button>');
		expect(focusableIn(root)).toHaveLength(1);
	});

	it("returns nothing for a dialog with no controls", () => {
		expect(focusableIn(dialog("<p>read only</p>"))).toEqual([]);
	});
});

describe("Tab wrap", () => {
	const root = dialog("<button>first</button><button>second</button><button>last</button>");
	const focusables = focusableIn(root);

	it("lets the browser move between middle elements", () => {
		expect(tabForwardTarget(focusables, focusables[0] ?? null)).toBeNull();
		expect(tabBackwardTarget(focusables, focusables[2] ?? null)).toBeNull();
	});

	it("wraps forward from the last element and backward from the first", () => {
		expect(tabForwardTarget(focusables, focusables[2] ?? null)).toBe(focusables[0]);
		expect(tabBackwardTarget(focusables, focusables[0] ?? null)).toBe(focusables[2]);
	});

	it("pulls focus back in when it is outside the dialog", () => {
		// The page behind the modal, or nowhere at all: Tab must not continue out there.
		const outside = document.createElement("button");
		document.body.append(outside);
		expect(tabForwardTarget(focusables, outside)).toBe(focusables[0]);
		expect(tabBackwardTarget(focusables, outside)).toBe(focusables[2]);
		expect(tabForwardTarget(focusables, null)).toBe(focusables[0]);
		expect(tabBackwardTarget(focusables, null)).toBe(focusables[2]);
	});

	it("gives up rather than throwing when the dialog has no controls", () => {
		expect(tabForwardTarget([], document.body)).toBeNull();
		expect(tabBackwardTarget([], document.body)).toBeNull();
	});
});
