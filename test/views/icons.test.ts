/**
 * @vitest-environment jsdom
 *
 * The icon set, checked in both directions: a name the code asks for has to be drawable, and a
 * glyph has to actually draw something.
 *
 * Nothing type-checks the strings here at the call site — `SvgIcon` is called with a name that
 * comes from a table, a ternary or a prop, and a typo in any of them renders `<g>{undefined}</g>`:
 * no error, no warning, an icon-shaped hole beside a label.
 */

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { SidebarMorphIcon } from "../../web/src/primitives/icons/MorphIcons.tsx";
import { SvgIcon } from "../../web/src/primitives/SvgIcon.tsx";
import { ICON_GLYPHS, type SvgIconName } from "../../web/src/primitives/icons/index.ts";
import { GLYPH_INSET, SVG_BASE } from "../../web/src/primitives/icons/svg-base.ts";
import { stubLayoutApis } from "../dom-stubs.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
stubLayoutApis();

const WEB = join(import.meta.dirname, "..", "..", "web", "src");
const NAMES = Object.keys(ICON_GLYPHS) as SvgIconName[];

let root: ReturnType<typeof createRoot> | null = null;
let container: HTMLDivElement | null = null;

async function draw(element: ReturnType<typeof createElement>): Promise<SVGSVGElement> {
	container = document.createElement("div");
	document.body.append(container);
	root = createRoot(container);
	await act(async () => {
		root?.render(element);
	});
	const svg = container.querySelector("svg");
	if (svg === null) throw new Error("no svg");
	return svg;
}

function sources(dir: string): string[] {
	const found: string[] = [];
	for (const name of readdirSync(dir)) {
		const path = join(dir, name);
		if (statSync(path).isDirectory()) {
			found.push(...sources(path));
			continue;
		}
		if (path.endsWith(".tsx") || path.endsWith(".ts")) found.push(readFileSync(path, "utf8"));
	}
	return found;
}

/** Every glyph name the console names in source, however it names it. */
function namesAskedFor(): string[] {
	const asked = new Set<string>();
	for (const text of sources(WEB)) {
		for (const match of text.matchAll(/\bname="([A-Za-z]+)"/g)) asked.add(match[1] as string);
		for (const match of text.matchAll(/\bicon: "([A-Za-z]+)"/g)) asked.add(match[1] as string);
		// A ternary on the icon name: `name={copied ? "check" : "copy"}`.
		for (const match of text.matchAll(/name=\{[^}]*\?\s*"([A-Za-z]+)"\s*:\s*"([A-Za-z]+)"[^}]*\}/g)) {
			asked.add(match[1] as string);
			asked.add(match[2] as string);
		}
	}
	return [...asked];
}

afterEach(() => {
	act(() => root?.unmount());
	root = null;
	container?.remove();
	container = null;
});

describe("the registry", () => {
	it("holds a glyph for every name the console asks for", () => {
		const asked = namesAskedFor();

		// A name in source that the registry cannot draw is an icon-shaped hole. The reader is
		// the one that names most of them, so the list has to be more than a handful.
		expect(asked.length).toBeGreaterThan(20);
		expect(asked.filter((name) => !(name in ICON_GLYPHS))).toEqual([]);
	});

	it("draws every glyph it holds, none of them empty", async () => {
		for (const name of NAMES) {
			const svg = await draw(createElement(SvgIcon, { name }));
			const glyph = svg.querySelector("g");
			expect(glyph?.childElementCount, name).toBeGreaterThan(0);
			act(() => root?.unmount());
			root = null;
			container?.remove();
			container = null;
		}
	});

	it("holds no duplicate geometry, so two names are never one drawing", async () => {
		const shapes = new Map<string, string>();
		for (const name of NAMES) {
			const svg = await draw(createElement(SvgIcon, { name }));
			const drawn = svg.innerHTML;
			expect(shapes.get(drawn) ?? name, `${name} draws what ${shapes.get(drawn)} draws`).toBe(name);
			shapes.set(drawn, name);
			act(() => root?.unmount());
			root = null;
			container?.remove();
			container = null;
		}
	});
});

describe("one icon", () => {
	it("draws at the size it was given, and 15 by default", async () => {
		const svg = await draw(createElement(SvgIcon, { name: "check", size: 12 }));

		expect(svg.getAttribute("width")).toBe("12");
		expect(svg.getAttribute("height")).toBe("12");

		const fallback = await draw(createElement(SvgIcon, { name: "check" }));
		expect(fallback.getAttribute("width")).toBe("15");
	});

	it("carries the shared stroke, and hides itself from a screen reader", async () => {
		const svg = await draw(createElement(SvgIcon, { name: "close" }));

		expect(svg.getAttribute("viewBox")).toBe("0 0 24 24");
		expect(svg.getAttribute("stroke")).toBe("currentColor");
		expect(svg.getAttribute("stroke-width")).toBe(String(SVG_BASE.strokeWidth));
		// The button around it carries the label; a glyph read aloud would repeat it.
		expect(svg.getAttribute("aria-hidden")).toBe("true");
	});

	it("draws through the inset, not against the edge of its box", async () => {
		const svg = await draw(createElement(SvgIcon, { name: "check" }));

		// The literal, not the exported constant: importing it would let a change to the inset
		// pass this test, which is the one thing it exists to stop.
		expect(svg.querySelector("g")?.getAttribute("transform")).toBe("translate(1.8 1.8) scale(0.85)");
		expect(GLYPH_INSET).toBe("translate(1.8 1.8) scale(0.85)");
	});

	it("keeps no <title>, which would duplicate the console's own tip", async () => {
		const svg = await draw(createElement(SvgIcon, { name: "check" }));

		expect(svg.querySelector("title")).toBeNull();
	});

	it("rotates on request, with the motion a chevron needs", async () => {
		const svg = await draw(createElement(SvgIcon, { name: "chevron", rotated: true }));

		expect(svg.style.transform).toBe("rotate(180deg)");
		expect(svg.style.transition).toContain("transform");
	});

	it("stands still when it was not asked to rotate", async () => {
		const svg = await draw(createElement(SvgIcon, { name: "chevron" }));

		expect(svg.style.transform).toBe("");
	});

	it("adds a caller's class next to the shared one", async () => {
		const svg = await draw(createElement(SvgIcon, { name: "check", className: "spin" }));

		expect(svg.getAttribute("class")).toBe("icon spin");
	});
});

describe("the sidebar's own glyph", () => {
	it("moves its strokes when the rail is collapsed instead of swapping drawings", async () => {
		const expanded = await draw(createElement(SidebarMorphIcon, { collapsed: false }));
		const lines = [...expanded.querySelectorAll("line")];
		expect(lines[0]?.style.transform).toBe("translateX(0px)");

		const collapsed = await draw(createElement(SidebarMorphIcon, { collapsed: true }));
		const moved = [...collapsed.querySelectorAll("line")];
		expect(moved[0]?.style.transform).toBe("translateX(-2px)");
		// The same geometry either way: this icon slides, it does not redraw.
		expect(moved).toHaveLength(lines.length);
	});
});
