/**
 * Every animation a CSS module names must be defined in that same module.
 *
 * The build rewrites an `animation` name inside a module into a hashed, scoped name. When the
 * keyframes are declared in `tokens/global.css` — a shared spinner, a pulse, an entrance — the
 * rewritten name matches nothing, so the animation silently does nothing: no warning, no
 * console error, a ring that simply stands still. That is what seven of these rules quietly
 * did, and no test noticed because a still ring looks like a ring.
 *
 * The way out is to keep shared motion in `global.css` as an `.anim-*` utility and apply it
 * next to the module's own class, so this test can hold the line: a module owns what it names.
 */

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(import.meta.dirname, "..", "..", "web", "src");

/** Timing keywords and shorthands that are not keyframe names. */
const KEYWORDS = new Set([
	"none",
	"normal",
	"reverse",
	"alternate",
	"alternate-reverse",
	"forwards",
	"backwards",
	"both",
	"infinite",
	"linear",
	"ease",
	"ease-in",
	"ease-out",
	"ease-in-out",
	"step-start",
	"step-end",
	"running",
	"paused",
	"initial",
	"inherit",
	"unset",
]);

function files(dir: string, found: string[] = []): string[] {
	for (const name of readdirSync(dir)) {
		const path = join(dir, name);
		if (statSync(path).isDirectory()) files(path, found);
		else if (name.endsWith(".module.css")) found.push(path);
	}
	return found;
}

/** The keyframe names a module declares itself. */
function declared(css: string): Set<string> {
	const names = new Set<string>();
	for (const match of css.matchAll(/@keyframes\s+([A-Za-z_][\w-]*)/g)) names.add(match[1]);
	return names;
}

/** The keyframe names a module's `animation` and `animation-name` declarations ask for. */
function requested(css: string): { name: string; where: string }[] {
	const found: { name: string; where: string }[] = [];
	const declarations = css.matchAll(/(?:^|[;{\s])(animation-name|animation)\s*:\s*([^;}]+)/g);
	for (const [, property, value] of declarations) {
		if (property === "animation" && value.trim() === "none") continue;
		// `var(--x)` and `cubic-bezier(...)` hold no keyframe name; strip them before reading.
		const bare = value.replace(/var\([^)]*\)/g, " ").replace(/[a-z-]*\([^)]*\)/gi, " ");
		for (const token of bare.split(/[\s,]+/)) {
			if (token.length === 0) continue;
			// Durations, delays, counts and line names are not keyframes.
			if (/^[-+]?\d*\.?\d+(ms|s)$/.test(token)) continue;
			if (/^[-+]?\d*\.?\d+$/.test(token)) continue;
			if (KEYWORDS.has(token)) continue;
			if (property === "animation" && !/^[A-Za-z_][\w-]*$/.test(token)) continue;
			found.push({ name: token, where: `${property}: ${value.trim()}` });
		}
	}
	return found;
}

describe("CSS module animations", () => {
	it("names only keyframes the module itself declares", () => {
		const offenders: string[] = [];
		for (const path of files(ROOT)) {
			// Comments mention animations in prose; only declarations count.
			const css = readFileSync(path, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
			const own = declared(css);
			for (const { name, where } of requested(css)) {
				if (own.has(name)) continue;
				offenders.push(
					`${relative(ROOT, path)} asks for \`${name}\` (${where}) but declares no such keyframes`,
				);
			}
		}
		expect(offenders, offenders.join("\n")).toEqual([]);
	});

	it("stops a loop it declares when the reader asked for less motion", () => {
		// The global rule collapses `*` to 1ms; a module that loops needs to stop instead, or the
		// loop becomes a strobe — the boot frame's scan ran `infinite` with no guard at all.
		const offenders: string[] = [];
		for (const path of files(ROOT)) {
			const css = readFileSync(path, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
			if (!/(?:^|[;{\s])(animation-name|animation)\s*:[^;}]*\binfinite\b/.test(css)) continue;
			if (/@media\s*\(prefers-reduced-motion:\s*reduce\)/.test(css)) continue;
			offenders.push(`${relative(ROOT, path)} loops and has no @media (prefers-reduced-motion: reduce)`);
		}
		expect(offenders, offenders.join("\n")).toEqual([]);
	});

	it("finds the modules at all, so a broken glob cannot pass silently", () => {
		expect(files(ROOT).length).toBeGreaterThan(20);
	});
});
