/**
 * The console's number, size and time readouts.
 *
 * These are the figures two surfaces used to disagree about — `86.2 万` in the top bar and
 * `10.6M` in the inspector for the same token count — so the boundaries are pinned here:
 * where a unit starts, where the tenth is dropped, and what an absent value prints.
 */

import { describe, expect, it } from "vitest";
import { formatBytes, formatCost, formatDateTime, formatRelativeTime, formatTokens } from "../../web/src/format/index.ts";

describe("a token count as a reading", () => {
	it("prints a count under a thousand as itself", () => {
		expect(formatTokens(0)).toBe("0");
		expect(formatTokens(999)).toBe("999");
	});

	it("switches to thousands at exactly a thousand", () => {
		expect(formatTokens(1000)).toBe("1k");
		expect(formatTokens(4406)).toBe("4.4k");
	});

	it("switches to millions at exactly a million", () => {
		expect(formatTokens(1_000_000)).toBe("1M");
		expect(formatTokens(2_325_217)).toBe("2.3M");
	});

	it("keeps the tenth below two hundred of a unit", () => {
		expect(formatTokens(141_511)).toBe("141.5k");
		expect(formatTokens(10_616_191)).toBe("10.6M");
	});

	it("drops the tenth from two hundred up, where it is noise", () => {
		expect(formatTokens(492_315_520)).toBe("492M");
		expect(formatTokens(200_000)).toBe("200k");
	});

	it("drops a trailing .0 instead of printing one", () => {
		expect(formatTokens(2_000_000)).toBe("2M");
		expect(formatTokens(110_000)).toBe("110k");
	});

	it("says -- for a count nobody reported", () => {
		expect(formatTokens(null)).toBe("--");
		expect(formatTokens(undefined)).toBe("--");
		expect(formatTokens(Number.NaN)).toBe("--");
	});

	it("never prints a negative count", () => {
		expect(formatTokens(-5)).toBe("0");
	});
});

describe("money", () => {
	it("keeps a sub-dollar session out of $0.00", () => {
		expect(formatCost(0.015)).toBe("$0.015");
	});

	it("shows two cents once the session is worth a dollar", () => {
		expect(formatCost(1.5)).toBe("$1.50");
	});

	it("prints an exact zero, and -- for no figure at all", () => {
		expect(formatCost(0)).toBe("$0.00");
		expect(formatCost(undefined)).toBe("--");
	});
});

describe("a file's weight", () => {
	it("stays in bytes below a kilobyte", () => {
		expect(formatBytes(0)).toBe("0 B");
		expect(formatBytes(1023)).toBe("1023 B");
	});

	it("moves to one decimal of a kilobyte at exactly 1024", () => {
		expect(formatBytes(1024)).toBe("1.0 KB");
		expect(formatBytes(3234)).toBe("3.2 KB");
	});
});

describe("the sidebar's relative clock", () => {
	const at = (iso: string) => formatRelativeTime(iso, Date.parse("2026-01-02T12:00:00Z"));

	it("says now inside the first minute", () => {
		expect(at("2026-01-02T11:59:40Z")).toBe("now");
	});

	it("counts minutes, then hours, then days", () => {
		expect(at("2026-01-02T11:53:00Z")).toBe("7m");
		expect(at("2026-01-02T09:00:00Z")).toBe("3h");
		expect(at("2025-12-31T12:00:00Z")).toBe("2d");
	});

	it("has nothing to say about a missing or unparseable stamp", () => {
		expect(formatRelativeTime(undefined)).toBe("");
		expect(formatRelativeTime("not a date")).toBe("");
	});
});

describe("when a file was written", () => {
	it("prints one date shape, day and minute", () => {
		const text = formatDateTime("2026-01-02T03:04:00Z");
		expect(text).toContain("2026");
		expect(text).toMatch(/\d{1,2}:\d{2}/);
	});

	it("has nothing to say about a missing or unparseable stamp", () => {
		expect(formatDateTime(undefined)).toBe("");
		expect(formatDateTime("not a date")).toBe("");
	});
});
