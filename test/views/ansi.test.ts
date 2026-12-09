/**
 * @vitest-environment jsdom
 *
 * ANSI SGR parsing for terminal output: the 16 basic colours as theme palette classes,
 * the 256-colour cube and truecolor as literal colours, and everything else dropped.
 */

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { type AnsiSegment, AnsiText, parseAnsi } from "../../web/src/features/stream/entry/AnsiText.tsx";

// React only narrates warnings out of act() when the test environment says it may.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** The tone of the one segment the input produces. */
function toneOf(text: string): unknown {
	const segments = parseAnsi(text);
	expect(segments).toHaveLength(1);
	return segments[0]?.tone;
}

/** Tones of every segment, as a plain list so a whole line can be asserted at once. */
function tones(text: string): unknown[] {
	return parseAnsi(text).map((segment: AnsiSegment) => segment.tone);
}

describe("plain text", () => {
	it("returns the input untouched when it carries no escape", () => {
		expect(parseAnsi("plain output")).toEqual([{ text: "plain output" }]);
	});

	it("returns nothing for an empty string", () => {
		expect(parseAnsi("")).toEqual([{ text: "" }]);
	});
});

describe("the 16 basic colours", () => {
	it("maps SGR colour numbers to palette classes", () => {
		expect(toneOf("\x1b[31mred\x1b[0m")).toEqual({ className: "red" });
		expect(toneOf("\x1b[92mgreen\x1b[0m")).toEqual({ className: "green" });
		expect(toneOf("\x1b[1mbold\x1b[0m")).toEqual({ className: "bold" });
		expect(toneOf("\x1b[2mdim\x1b[0m")).toEqual({ className: "dim" });
	});

	it("keeps the tone across plain runs and clears it on a reset", () => {
		expect(tones("a\x1b[32mbc\x1b[0md")).toEqual([undefined, { className: "green" }, undefined]);
	});

	it("clears the tone on the empty SGR form", () => {
		expect(tones("\x1b[35mx\x1b[my")).toEqual([{ className: "magenta" }, undefined]);
	});

	it("treats a foreground or background reset as clearing the tone", () => {
		expect(toneOf("\x1b[31;39mx")).toBeUndefined();
		expect(toneOf("\x1b[31;49mx")).toBeUndefined();
	});

	it("keeps the last colour of a multi-code sequence", () => {
		expect(toneOf("\x1b[31;34mx")).toEqual({ className: "blue" });
	});

	it("ignores codes it does not paint and keeps the tone it already has", () => {
		// 4 is underline, 7 reverse video: the transcript is not a terminal.
		expect(toneOf("\x1b[31;4;7mx")).toEqual({ className: "red" });
	});
});

describe("the 256-colour palette", () => {
	it("paints the first 16 as palette classes, so they follow the theme", () => {
		expect(toneOf("\x1b[38;5;1mx")).toEqual({ className: "red" });
		expect(toneOf("\x1b[38;5;9mx")).toEqual({ className: "red" });
		expect(toneOf("\x1b[38;5;8mx")).toEqual({ className: "brightBlack" });
		expect(toneOf("\x1b[38;5;15mx")).toEqual({ className: "whiteBright" });
	});

	it("paints the 6x6x6 cube as literal colours", () => {
		expect(toneOf("\x1b[38;5;16mx")).toEqual({ color: "rgb(0, 0, 0)" });
		expect(toneOf("\x1b[38;5;196mx")).toEqual({ color: "rgb(255, 0, 0)" });
		expect(toneOf("\x1b[38;5;231mx")).toEqual({ color: "rgb(255, 255, 255)" });
		expect(toneOf("\x1b[38;5;22mx")).toEqual({ color: "rgb(0, 95, 0)" });
	});

	it("paints the grayscale ramp as literal colours", () => {
		expect(toneOf("\x1b[38;5;232mx")).toEqual({ color: "rgb(8, 8, 8)" });
		expect(toneOf("\x1b[38;5;244mx")).toEqual({ color: "rgb(128, 128, 128)" });
		expect(toneOf("\x1b[38;5;255mx")).toEqual({ color: "rgb(238, 238, 238)" });
	});

	it("applies codes that follow an extended colour", () => {
		// The bug this replaced: the extra parameters were read as codes of their own.
		expect(toneOf("\x1b[38;5;196;4mx")).toEqual({ color: "rgb(255, 0, 0)" });
		expect(toneOf("\x1b[1;38;5;196mx")).toEqual({ color: "rgb(255, 0, 0)" });
		expect(tones("\x1b[38;5;196mred\x1b[32mgreen")).toEqual([{ color: "rgb(255, 0, 0)" }, { className: "green" }]);
	});

	it("drops an out-of-range index instead of painting something wrong", () => {
		expect(toneOf("\x1b[38;5;999mx")).toBeUndefined();
		expect(toneOf("\x1b[38;5;mx")).toBeUndefined();
	});

	it("drops background colours but still consumes their parameters", () => {
		expect(toneOf("\x1b[48;5;196mx")).toBeUndefined();
		expect(toneOf("\x1b[48;5;196;31mx")).toEqual({ className: "red" });
	});
});

describe("truecolor", () => {
	it("paints a 24-bit triple", () => {
		expect(toneOf("\x1b[38;2;255;128;0mx")).toEqual({ color: "rgb(255, 128, 0)" });
	});

	it("applies codes that follow the triple", () => {
		expect(toneOf("\x1b[38;2;1;2;3;32mx")).toEqual({ className: "green" });
	});

	it("drops a triple whose channels are not bytes", () => {
		expect(toneOf("\x1b[38;2;300;0;0mx")).toBeUndefined();
		expect(toneOf("\x1b[38;2;0;0mx")).toBeUndefined();
	});

	it("drops truecolor backgrounds", () => {
		expect(toneOf("\x1b[48;2;1;2;3mx")).toBeUndefined();
	});
});

describe("sequences that are not colours", () => {
	it("strips erase-line and cursor codes instead of printing them", () => {
		expect(parseAnsi("done\x1b[K\n")).toEqual([{ text: "done" }, { text: "\n" }]);
	});

	it("strips an OSC title sequence", () => {
		expect(parseAnsi("\x1b]0;a title\x07ready")).toEqual([{ text: "ready" }]);
	});

	it("collapses a carriage return, as a progress bar rewrite would", () => {
		expect(parseAnsi("10%\r20%")).toEqual([{ text: "10%" }, { text: "20%" }]);
	});
});

describe("rendering", () => {
	/** Paints `text` and returns the spans it produced, paired with their colour. */
	function spansOf(text: string): { text: string; color: string }[] {
		const container = document.createElement("div");
		const root = createRoot(container);
		act(() => root.render(createElement(AnsiText, { text })));
		const spans = [...container.querySelectorAll("span")].map((span) => ({
			text: span.textContent ?? "",
			color: (span as HTMLElement).style.color,
		}));
		act(() => root.unmount());
		return spans;
	}

	it("styles a basic colour through the palette class", () => {
		const spans = spansOf("\x1b[31mred\x1b[0m plain");
		expect(spans.map((span) => span.text)).toEqual(["red"]);
		expect(spans[0]?.color).toBe("");
	});

	it("styles an extended colour inline, which is what the palette cannot name", () => {
		expect(spansOf("\x1b[38;5;196mred").map((span) => span.color)).toEqual(["rgb(255, 0, 0)"]);
		expect(spansOf("\x1b[38;2;1;2;3mrgb").map((span) => span.color)).toEqual(["rgb(1, 2, 3)"]);
	});

	it("leaves plain text as text, with no span to style", () => {
		expect(spansOf("plain")).toEqual([]);
	});
});
