/**
 * The console's one set of number, size and time readouts.
 *
 * These were four private copies before: `formatTokens` and `oneDecimal` existed twice with
 * *different* unit vocabularies — the top bar said `86.2 万`, the inspector said `10.6M` for
 * the same kind of figure — and `sizeOf`/`whenOf` were written out once per settings pane.
 * A number is now formatted in one place, so two surfaces cannot disagree about it.
 *
 * Units are `k`/`M` rather than `千`/`万` because the numbers a reader compares them against
 * are quoted that way everywhere else: a 196k context window, a 1M model. `万` asked for a
 * conversion in the head before the comparison could start.
 *
 * Everything here is pure and Node-testable: no DOM, no React, no formatting that depends on
 * a render.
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

/** Money keeps cents visible; a sub-dollar session keeps its millesimals instead of `$0.00`. */
export function formatCost(cost: number | null | undefined): string {
	if (typeof cost !== "number" || !Number.isFinite(cost)) return "--";
	const safe = Math.max(0, cost);
	if (safe === 0) return "$0.00";
	return safe < 1 ? `$${safe.toFixed(3)}` : `$${safe.toFixed(2)}`;
}

/** A file's weight, one decimal of a kilobyte. A directory's item count is not a size. */
export function formatBytes(bytes: number): string {
	return bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} KB`;
}

/**
 * How long ago, in the sidebar's short vocabulary: `now`, `7m`, `3h`, `2d`.
 *
 * Empty string for a timestamp the file does not carry or cannot parse: whether that reads as
 * a dash or as nothing is the caller's decision, and the two panes disagree on purpose.
 */
export function formatRelativeTime(iso: string | undefined, now: number = Date.now()): string {
	if (iso === undefined) return "";
	const then = Date.parse(iso);
	if (Number.isNaN(then)) return "";
	const minutes = Math.max(0, Math.round((now - then) / 60_000));
	if (minutes < 1) return "now";
	if (minutes < 60) return `${minutes}m`;
	const hours = Math.round(minutes / 60);
	if (hours < 24) return `${hours}h`;
	return `${Math.round(hours / 24)}d`;
}

/** When a file was last written, in the console's one date shape; empty when there is none. */
export function formatDateTime(iso: string | undefined): string {
	if (iso === undefined) return "";
	const at = new Date(iso);
	if (Number.isNaN(at.getTime())) return "";
	return `${at.toLocaleDateString("zh-CN")} ${at.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })}`;
}
