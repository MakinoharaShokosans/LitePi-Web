/**
 * The session panel's arithmetic, away from JSX.
 *
 * `141511` is a count; `141.5k` is a reading. The difference is the whole point of these
 * functions, and it is not something a render test can check well — so the boundaries live
 * here: where a unit starts, where the tenth is dropped, where the meter turns amber.
 */

import { describe, expect, it } from "vitest";
import { formatTokens, readContext, shortId } from "../../web/src/features/inspector/session-view.ts";

describe("a token count as a reading", () => {
	it("prints a count under a thousand as itself", () => {
		expect(formatTokens(0)).toBe("0");
		expect(formatTokens(999)).toBe("999");
	});

	it("switches to thousands at exactly a thousand", () => {
		expect(formatTokens(1000)).toBe("1k");
		expect(formatTokens(4406)).toBe("4.4k");
	});

	it("keeps the tenth below two hundred of a unit", () => {
		expect(formatTokens(141_511)).toBe("141.5k");
		expect(formatTokens(10_616_191)).toBe("10.6M");
		expect(formatTokens(2_325_217)).toBe("2.3M");
	});

	it("drops the tenth from two hundred up, where it is noise", () => {
		expect(formatTokens(492_315_520)).toBe("492M");
		expect(formatTokens(200_000)).toBe("200k");
	});

	it("drops a trailing .0 instead of printing one", () => {
		expect(formatTokens(2_000_000)).toBe("2M");
	});

	it("says -- for a count pi has not reported", () => {
		expect(formatTokens(null)).toBe("--");
		expect(formatTokens(undefined)).toBe("--");
		expect(formatTokens(Number.NaN)).toBe("--");
	});

	it("never prints a negative count", () => {
		expect(formatTokens(-5)).toBe("0");
	});
});

describe("the context block", () => {
	it("reads a percentage, both counts and the remainder", () => {
		const reading = readContext({ tokens: 141_511, contextWindow: 196_000 });

		// 141511 / 196000 = 72.2% — a whole-number percentage is a budget, not a measurement.
		expect(reading.percent).toBe(72);
		expect(reading.used).toBe("141.5k");
		expect(reading.window).toBe("196k");
		expect(reading.remaining).toBe("54.5k");
	});

	it("turns tight only past ninety percent", () => {
		expect(readContext({ tokens: 176_400, contextWindow: 196_000 }).tight).toBe(false);
		expect(readContext({ tokens: 176_500, contextWindow: 196_000 }).tight).toBe(true);
		// 190000 / 196000 = 96.94%: the percentage is a budget, so it rounds up to 97 rather
		// than being cut down to the smaller number.
		const past = readContext({ tokens: 190_000, contextWindow: 196_000 });
		expect(past.tight).toBe(true);
		expect(past.percent).toBe(97);
	});

	it("never reads past a hundred percent or below zero", () => {
		expect(readContext({ tokens: 400_000, contextWindow: 196_000 }).percent).toBe(100);
		expect(readContext({ tokens: -1, contextWindow: 196_000 }).percent).toBe(0);
		expect(readContext({ tokens: 400_000, contextWindow: 196_000 }).remaining).toBe("0");
	});

	it("has no remainder when pi has not reported a window", () => {
		const reading = readContext({ tokens: 141_511 });
		expect(reading.percent).toBe(0);
		expect(reading.window).toBe("--");
		expect(reading.remaining).toBeNull();
	});

	it("has nothing to read before stats land", () => {
		const reading = readContext(null);
		expect(reading).toEqual({ percent: 0, used: "--", window: "--", remaining: null, tight: false });
	});
});

describe("a session id on one line", () => {
	it("keeps the head and the tail of a uuid, and drops the middle", () => {
		expect(shortId("01a22680-7597-74d6-b29f-6c110fd31180")).toBe("01a22680…1180");
	});

	it("leaves an id that already fits alone", () => {
		expect(shortId("s1")).toBe("s1");
	});

	it("says -- when there is no session yet", () => {
		expect(shortId(undefined)).toBe("--");
	});
});
