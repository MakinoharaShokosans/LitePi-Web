/**
 * The two browser APIs jsdom does not implement and this console's components do use.
 *
 * `ResizeObserver` sizes the custom scrollbar's thumb and `matchMedia` reads the system's
 * colour-scheme preference. Neither has a layout to measure in jsdom, so the stand-ins do
 * nothing: a test that asserts what is drawn does not need a thumb to move, and one that
 * asserts a theme choice does not need the operating system to have an opinion.
 *
 * Installing them is a test-environment concern, not a product one — the components are right
 * to assume a browser has them.
 */

interface ResizeObserverLike {
	observe: (target?: Element) => void;
	unobserve: (target?: Element) => void;
	disconnect: () => void;
}

export function stubLayoutApis(): void {
	const global = globalThis as { ResizeObserver?: unknown };
	if (global.ResizeObserver === undefined) {
		class SilentResizeObserver implements ResizeObserverLike {
			observe(): void {}
			unobserve(): void {}
			disconnect(): void {}
		}
		global.ResizeObserver = SilentResizeObserver;
	}

	// jsdom implements no scrolling: a menu that follows its highlight, or a transcript that
	// jumps to the tail, is a call rather than a movement.
	if (typeof Element !== "undefined" && typeof Element.prototype.scrollIntoView !== "function") {
		Element.prototype.scrollIntoView = function scrollIntoView(): void {};
	}

	if (typeof window !== "undefined" && typeof window.matchMedia !== "function") {
		window.matchMedia = ((query: string) => ({
			matches: false,
			media: query,
			onchange: null,
			addListener: () => undefined,
			removeListener: () => undefined,
			addEventListener: () => undefined,
			removeEventListener: () => undefined,
			dispatchEvent: () => false,
		})) as unknown as typeof window.matchMedia;
	}
}
