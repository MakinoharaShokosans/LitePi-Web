/**
 * Two things the console cannot afford to get wrong in a stylesheet, checked instead of
 * eyeballed: text has enough contrast to be text, and the focus ring is visible against the
 * surface it is drawn on.
 *
 * This exists because both had already gone wrong. The smaller type tiers — 11px rail codes,
 * timestamps, row hints — were painted in `--ink-faint`, which is 2.1:1 on paper: a grey that
 * reads as "disabled" and that a screenshot review does not catch. And the ring colour is
 * chosen by the same token file, so a palette edit could quietly make focus invisible.
 *
 * These are not pixel assertions; they are the arithmetic WCAG defines (relative luminance
 * ratio, 1.05:1 for identical colours to 21:1 for black on white).
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const CSS = readFileSync(join(import.meta.dirname, "..", "..", "web", "src", "tokens", "tokens.css"), "utf8");

/** The custom properties declared in one theme block, as `#rrggbb` strings. */
function themeTokens(theme: "light" | "dark"): Record<string, string> {
	const start = CSS.indexOf(theme === "light" ? '[data-theme="light"]' : '[data-theme="dark"]');
	expect(start, `${theme} block`).toBeGreaterThan(-1);
	const open = CSS.indexOf("{", start);
	const close = CSS.indexOf("\n}", open);
	const body = CSS.slice(open + 1, close);
	const tokens: Record<string, string> = {};
	for (const match of body.matchAll(/(--[\w-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)) {
		tokens[match[1]] = match[2].toLowerCase();
	}
	return tokens;
}

/** WCAG relative luminance of a `#rrggbb` colour. */
function luminance(hex: string): number {
	const channel = (offset: number) => {
		const value = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255;
		return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
	};
	return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

/** WCAG contrast ratio between two opaque colours. */
export function contrast(a: string, b: string): number {
	const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
	return (light + 0.05) / (dark + 0.05);
}

/** Every surface text is painted on. */
const SURFACES = ["--bg-paper", "--bg-panel", "--bg-recessed"] as const;

/** Tokens allowed to paint a glyph. `--ink-faint` is deliberately absent. */
const TEXT_TOKENS = ["--ink-primary", "--ink-secondary", "--ink-muted", "--ink-hint"] as const;

/** Non-text contrast: 3:1 is the WCAG floor for a focus indicator. */
const RING_TOKENS = ["--line-strong", "--ink-primary"] as const;

describe.each(["light", "dark"] as const)("%s theme", (theme) => {
	const tokens = themeTokens(theme);

	it("declares every token the console paints with", () => {
		for (const name of [...SURFACES, ...TEXT_TOKENS, ...RING_TOKENS]) {
			expect(tokens[name], `${name} in ${theme}`).toMatch(/^#[0-9a-f]{6}$/);
		}
	});

	it.each(TEXT_TOKENS)("%s clears AA (4.5:1) on every surface", (ink) => {
		for (const surface of SURFACES) {
			const ratio = contrast(tokens[ink], tokens[surface]);
			expect(ratio, `${ink} on ${surface}`).toBeGreaterThanOrEqual(4.5);
		}
	});

	it.each(RING_TOKENS)("%s clears 3:1 on the panel it rings", (ring) => {
		for (const surface of SURFACES) {
			const ratio = contrast(tokens[ring], tokens[surface]);
			expect(ratio, `${ring} on ${surface}`).toBeGreaterThanOrEqual(3);
		}
	});

	// The invariant, not the value: faint is a decoration colour — hairlines, dots, disabled
	// knobs. If a palette change ever lifts it to AA, this fails and says where the token
	// belongs instead of letting it drift back into labels.
	it("keeps --ink-faint below AA so it cannot be used for text", () => {
		for (const surface of SURFACES) {
			const ratio = contrast(tokens["--ink-faint"], tokens[surface]);
			expect(ratio, `--ink-faint on ${surface}`).toBeLessThan(4.5);
		}
	});

	it("keeps the paper the app sits on lighter than the panels on it", () => {
		expect(luminance(tokens["--bg-paper"])).toBeLessThan(luminance(tokens["--bg-panel"]));
	});
});

describe("contrast()", () => {
	it("returns the WCAG extremes for black and white", () => {
		expect(contrast("#000000", "#ffffff")).toBeCloseTo(21, 5);
		expect(contrast("#ffffff", "#ffffff")).toBeCloseTo(1, 5);
	});

	it("is symmetric", () => {
		expect(contrast("#141416", "#fbfbfb")).toBeCloseTo(contrast("#fbfbfb", "#141416"), 10);
	});
});
