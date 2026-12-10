/**
 * What the session panel prints, as numbers rather than as a component's arithmetic.
 *
 * Two rules live here because both are easy to get subtly wrong in JSX: a token count is
 * abbreviated to three or four characters before it is compared with anything, and a context
 * reading is a percentage *and* a remainder, since `141.5k / 196k` is arithmetic the reader
 * should not have to do in their head.
 *
 * Token counts themselves come from `format/index.ts`, so the drawer and the top bar cannot
 * abbreviate the same figure two ways.
 */

import { formatTokens } from "../../format/index.ts";

export interface ContextReading {
	/** 0–100, whole numbers: a percentage with a decimal in it is a measurement, not a budget. */
	percent: number;
	/** `141.5k`, or `--` when pi has not reported a context yet. */
	used: string;
	/** `196k`, or `--`. */
	window: string;
	/** `54.5k`, or `null` when there is no window to subtract from. */
	remaining: string | null;
	/** True past 90%: the one place in this panel that is allowed to turn amber. */
	tight: boolean;
}

/** The context block: one percentage, two counts, and the remainder nobody should compute. */
export function readContext(usage: { tokens?: number | null; contextWindow?: number | null } | null | undefined): ContextReading {
	const used = typeof usage?.tokens === "number" ? usage.tokens : null;
	const window = typeof usage?.contextWindow === "number" && usage.contextWindow > 0 ? usage.contextWindow : null;
	const fraction = used === null || window === null ? 0 : used / window;
	const percent = Math.min(100, Math.max(0, Math.round(fraction * 100)));
	return {
		percent,
		used: formatTokens(used),
		window: formatTokens(window),
		remaining: used === null || window === null ? null : formatTokens(Math.max(0, window - used)),
		// Off the fraction, not the rounded percentage: 90.05% reads as "90%" and is already
		// over the line the colour is drawn at.
		tight: used !== null && window !== null && fraction > 0.9,
	};
}

/** The tail of a session id, so a 36-character uuid fits on one line beside its copy button. */
export function shortId(sessionId: string | undefined): string {
	if (sessionId === undefined || sessionId.length <= 16) return sessionId ?? "--";
	return `${sessionId.slice(0, 8)}…${sessionId.slice(-4)}`;
}
