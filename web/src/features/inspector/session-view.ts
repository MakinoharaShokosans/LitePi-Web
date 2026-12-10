/**
 * What the session panel prints, as numbers rather than as a component's arithmetic.
 *
 * Two rules live here because both are easy to get subtly wrong in JSX: a token count is
 * abbreviated to three or four characters before it is compared with anything, and a context
 * reading is a percentage *and* a remainder, since `141.5k / 196k` is arithmetic the reader
 * should not have to do in their head.
 *
 * The abbreviation is in the console's own numbers, not pi's: `10.6M` is ten point six million
 * tokens, and the unit is named once in the block's caption rather than on every row.
 */

const KILO = 1_000;
const MEGA = 1_000_000;

/** One decimal with a trailing `.0` dropped, so `2.3M` and `492M` both read. */
function oneDecimal(value: number): string {
	const rounded = Math.round(value * 10) / 10;
	return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

/**
 * A token count with its unit: `4.4k`, `141.5k`, `10.6M`, `492M`.
 *
 * Past 200 of a unit the tenth is dropped — `492M` is already four characters of number, and
 * the digit after the point of a half-billion count is noise in a 312px drawer. Below that the
 * tenth stays, because `10.6M` and `2.3M` differ by a meaningful amount at that size.
 */
export function formatTokens(tokens: number | null | undefined): string {
	if (typeof tokens !== "number" || !Number.isFinite(tokens)) return "--";
	const whole = Math.max(0, Math.round(tokens));
	if (whole < KILO) return String(whole);
	const scaled = whole < MEGA ? whole / KILO : whole / MEGA;
	const unit = whole < MEGA ? "k" : "M";
	return `${scaled >= 200 ? Math.round(scaled) : oneDecimal(scaled)}${unit}`;
}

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
