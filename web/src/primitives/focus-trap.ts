/**
 * Where Tab goes inside a modal.
 *
 * The browser moves focus to the next element in the document, which for a dialog in a
 * portal means the page behind it. These decide when to wrap instead, and both return
 * `null` when the browser's own move already stays inside the dialog.
 */

/**
 * Elements a dialog can hand focus to. Visibility is not tested: the dialogs here render
 * only what they show, so a match is something the reader can reach.
 */
const FOCUSABLE_SELECTOR = [
	"a[href]",
	"button:not([disabled])",
	"input:not([disabled])",
	"select:not([disabled])",
	"textarea:not([disabled])",
	"[tabindex]:not([tabindex='-1'])",
].join(",");

/** The focusable elements inside `root`, in document order. */
export function focusableIn(root: HTMLElement): HTMLElement[] {
	return [...root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)];
}

/** The element Tab should land on, or `null` to let the browser move focus itself. */
export function tabForwardTarget(focusables: HTMLElement[], active: Element | null): HTMLElement | null {
	const first = focusables[0];
	const last = focusables.at(-1);
	if (first === undefined || last === undefined) return null;
	// Focus outside the dialog (the page behind it, or nothing at all) comes back in.
	if (active === null || !focusables.includes(active as HTMLElement)) return first;
	return active === last ? first : null;
}

/** The element Shift+Tab should land on, or `null` to let the browser move focus itself. */
export function tabBackwardTarget(focusables: HTMLElement[], active: Element | null): HTMLElement | null {
	const first = focusables[0];
	const last = focusables.at(-1);
	if (first === undefined || last === undefined) return null;
	if (active === null || !focusables.includes(active as HTMLElement)) return last;
	return active === first ? last : null;
}
