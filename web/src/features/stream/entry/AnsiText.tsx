/**
 * Renders text that carries ANSI SGR colour codes (bash and tool output) as styled
 * spans. Everything that is not a colour is stripped, so escape codes never reach the DOM.
 */

import { useMemo } from "react";
import styles from "./AnsiText.module.css";

/** A run of text and the styling that applies to it. Absent means unstyled. */
export interface AnsiSegment {
	text: string;
	tone?: AnsiTone;
}

/**
 * A tone is either one of the theme's palette classes (the 16 basic colours, bold, dim)
 * or a literal colour from the 256-colour cube and truecolor forms.
 */
export type AnsiTone = { className: string } | { color: string };

/** SGR numbers that are palette classes: the 16 basic colours plus bold and dim. */
const PALETTE: Record<number, string> = {
	1: "bold",
	2: "dim",
	30: "black",
	31: "red",
	32: "green",
	33: "yellow",
	34: "blue",
	35: "magenta",
	36: "cyan",
	37: "white",
	90: "brightBlack",
	91: "red",
	92: "green",
	93: "yellow",
	94: "blue",
	95: "magenta",
	96: "cyan",
	97: "whiteBright",
};

/**
 * The first 16 entries of the 256-colour palette, as palette classes rather than fixed
 * values: `38;5;1` must paint the same red as `31`, which follows the theme.
 */
const BASIC_256 = [
	"black",
	"red",
	"green",
	"yellow",
	"blue",
	"magenta",
	"cyan",
	"white",
	"brightBlack",
	"red",
	"green",
	"yellow",
	"blue",
	"magenta",
	"cyan",
	"whiteBright",
] as const;

/** The 6 levels of the 256-colour cube, per channel. */
const CUBE_LEVELS = [0, 95, 135, 175, 215, 255] as const;

/** CSI escape sequences: the ones that carry styling, plus the ones to drop. */
const ESCAPE = /\x1b\[[0-9;]*[A-Za-z]|\x1b\][^\x07]*\x07|\r/g;

/** The colour a 256-palette index names: a palette class below 16, a literal above. */
function toneFrom256(index: number | undefined): AnsiTone | undefined {
	if (index === undefined || !Number.isInteger(index) || index < 0 || index > 255) return undefined;
	const basic = BASIC_256[index];
	if (basic !== undefined) return { className: basic };
	if (index >= 232) {
		const level = 8 + (index - 232) * 10;
		return { color: `rgb(${level}, ${level}, ${level})` };
	}
	const cube = index - 16;
	const red = CUBE_LEVELS[Math.floor(cube / 36) % 6];
	const green = CUBE_LEVELS[Math.floor(cube / 6) % 6];
	const blue = CUBE_LEVELS[cube % 6];
	return { color: `rgb(${red}, ${green}, ${blue})` };
}

/** A truecolor triple as a literal colour, or undefined when a channel is not a byte. */
function toneFromRgb(channels: (number | undefined)[]): AnsiTone | undefined {
	const painted = channels.every(
		(channel) => channel !== undefined && Number.isInteger(channel) && channel >= 0 && channel <= 255,
	);
	return painted ? { color: `rgb(${channels.join(", ")})` } : undefined;
}

/**
 * The tone after one SGR parameter list. Extended colours (`38;5;n`, `38;2;r;g;b`) consume
 * the parameters that belong to them, so a code that follows them still applies; background
 * colours are consumed and dropped, because a transcript is not a terminal.
 */
function nextTone(params: number[], tone: AnsiTone | undefined): AnsiTone | undefined {
	for (let index = 0; index < params.length; index += 1) {
		const code = params[index];
		if (code === undefined) continue;
		if (code === 0 || code === 39 || code === 49) {
			tone = undefined;
			continue;
		}

		if (code === 38 || code === 48) {
			const mode = params[index + 1];
			if (mode === 5) {
				const tone256 = toneFrom256(params[index + 2]);
				if (code === 38 && tone256 !== undefined) tone = tone256;
				index += 2;
				continue;
			}
			if (mode === 2) {
				const rgb = toneFromRgb([params[index + 2], params[index + 3], params[index + 4]]);
				if (code === 38 && rgb !== undefined) tone = rgb;
				index += 4;
				continue;
			}
			// An extended-colour form we do not know: drop the selector, keep the rest.
			continue;
		}

		const name = PALETTE[code];
		if (name !== undefined) tone = { className: name };
	}
	return tone;
}

/** A run of text, carrying a tone only when one applies, so an unstyled run stays bare. */
function segmentOf(text: string, tone: AnsiTone | undefined): AnsiSegment {
	return tone === undefined ? { text } : { text, tone };
}

/** Splits `text` into plain and toned runs; unreadable codes are dropped, not kept. */
export function parseAnsi(text: string): AnsiSegment[] {
	if (!text.includes("\x1b") && !text.includes("\r")) return [{ text }];

	const segments: AnsiSegment[] = [];
	let tone: AnsiTone | undefined;
	let cursor = 0;

	for (const match of text.matchAll(ESCAPE)) {
		const plain = text.slice(cursor, match.index);
		if (plain.length > 0) segments.push(segmentOf(plain, tone));
		cursor = match.index + match[0].length;

		if (!match[0].startsWith("\x1b[")) continue;
		// An empty list is a reset; an empty slot inside a list is a malformed code, which
		// parses to NaN and paints nothing rather than reading as a valid 0.
		const raw = match[0].slice(2, -1);
		const params = raw.length === 0 ? [0] : raw.split(";").map((part) => Number.parseInt(part, 10));
		tone = nextTone(params, tone);
	}

	const tail = text.slice(cursor);
	if (tail.length > 0) segments.push(segmentOf(tail, tone));
	return segments;
}

export function AnsiText({ text }: { text: string }) {
	const segments = useMemo(() => parseAnsi(text), [text]);
	return (
		<>
			{segments.map((segment, index) => {
				const tone = segment.tone;
				if (tone === undefined) return segment.text;
				return "className" in tone ? (
					<span key={index} className={styles[tone.className]}>
						{segment.text}
					</span>
				) : (
					<span key={index} style={{ color: tone.color }}>
						{segment.text}
					</span>
				);
			})}
		</>
	);
}
