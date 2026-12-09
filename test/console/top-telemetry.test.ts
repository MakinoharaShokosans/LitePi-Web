/**
 * `formatTelemetry`: the top bar keeps two figures (context meter, cost) and turns the
 * rest of the stats frame into one sentence for the meter's title and aria-label.
 *
 * The cases here are the ones the bar actually meets: a session before its first stats
 * frame, a window pi refuses to divide (null percent), a brand-new 0% session, and the
 * long run where the raw token count is seven digits wide.
 */

import { describe, expect, it } from "vitest";
import { formatTelemetry, type TelemetryInput } from "../../web/src/features/telemetry/TopTelemetryBar.tsx";

/** A mid-sized session: 82% of a 110 万 window, a little under two cents spent. */
const base: TelemetryInput = {
	cost: 0.015,
	tokens: { input: 12345, output: 3400, cacheRead: 56000, cacheWrite: 1200, total: 72945 },
	contextUsage: { percent: 82, tokens: 862000, contextWindow: 1_100_000 },
};

const reading = (over: TelemetryInput = base) => formatTelemetry(over);

describe("formatTelemetry", () => {
	it("prints nothing but two dashes before the first stats frame", () => {
		expect(formatTelemetry(undefined)).toEqual({
			ctxPercent: null,
			cost: "--",
			detail: "暂无会话统计",
		});
		expect(formatTelemetry(null)).toEqual({
			ctxPercent: null,
			cost: "--",
			detail: "暂无会话统计",
		});
	});

	it("keeps the context percent and one cost visible, and folds the rest into the sentence", () => {
		expect(reading()).toEqual({
			ctxPercent: 82,
			cost: "$0.015",
			detail:
				"上下文 82%，已用 86.2 万 / 110 万 token；输入 1.2 万 · 输出 3.4 千 · 缓存读 5.6 万 · 缓存写 1.2 千；本会话 $0.015",
		});
	});

	it("reports a 0% meter as 0, not as missing data", () => {
		const empty = reading({
			cost: 0,
			tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
			contextUsage: { percent: 0, tokens: 0, contextWindow: 200_000 },
		});
		expect(empty.ctxPercent).toBe(0);
		expect(empty.cost).toBe("$0.00");
		expect(empty.detail).toBe(
			"上下文 0%，已用 0 / 20 万 token；输入 0 · 输出 0 · 缓存读 0 · 缓存写 0；本会话 $0.00",
		);
	});

	it("never prints a naked seven-digit token count", () => {
		const long = reading({
			contextUsage: { percent: 63, tokens: 12_345_678, contextWindow: 2_000_000 },
		});
		expect(long.detail).toContain("已用 1234.6 万 / 200 万 token");
		expect(long.detail).not.toContain("12345678");
	});

	it("treats a null percent as unknown while still reporting the tokens it knows", () => {
		const unknown = reading({
			contextUsage: { percent: null, tokens: 862_000, contextWindow: 1_100_000 },
		});
		expect(unknown.ctxPercent).toBeNull();
		expect(unknown.detail).toContain("上下文占用未知，已用 86.2 万 / 110 万 token");
	});

	it("says nothing about tokens when the frame has no context usage at all", () => {
		const bare = reading({ cost: 1.4 });
		expect(bare).toEqual({
			ctxPercent: null,
			cost: "$1.40",
			detail: "上下文占用未知；本会话 $1.40",
		});
	});

	it("drops the used-tokens clause when pi has no token count for the window", () => {
		const windowOnly = reading({
			contextUsage: { percent: 40, tokens: null, contextWindow: 200_000 },
		});
		expect(windowOnly.ctxPercent).toBe(40);
		expect(windowOnly.detail).toContain("上下文 40%；");
		expect(windowOnly.detail).not.toContain("已用");
	});

	it("rounds a mono readout: whole percent above 10, one decimal below", () => {
		expect(
			reading({ contextUsage: { percent: 42.7, tokens: 1000, contextWindow: 500_000 } }).ctxPercent,
		).toBe(43);
		expect(
			reading({ contextUsage: { percent: 4.26, tokens: 1000, contextWindow: 500_000 } }).ctxPercent,
		).toBe(4.3);
		expect(reading({ contextUsage: { percent: 1.10234375, tokens: null, contextWindow: 0 } }).ctxPercent).toBe(
			1.1,
		);
	});

	it("clamps a percent pi reports outside 0-100", () => {
		expect(reading({ contextUsage: { percent: 137, tokens: null, contextWindow: 0 } }).ctxPercent).toBe(100);
		expect(reading({ contextUsage: { percent: -5, tokens: null, contextWindow: 0 } }).ctxPercent).toBe(0);
	});

	it("keeps a sub-dollar session out of `$0.00` and shows cents once it is worth one", () => {
		expect(reading({ cost: 0.015 }).cost).toBe("$0.015");
		expect(reading({ cost: 0.999 }).cost).toBe("$0.999");
		expect(reading({ cost: 1 }).cost).toBe("$1.00");
		expect(reading({ cost: 1.4 }).cost).toBe("$1.40");
	});

	it("prints -- for a cost the frame does not carry", () => {
		const costless = reading({ contextUsage: { percent: 5, tokens: null, contextWindow: 0 } });
		expect(costless.cost).toBe("--");
		expect(costless.detail).toBe("上下文 5%；本会话 --");
	});
});
