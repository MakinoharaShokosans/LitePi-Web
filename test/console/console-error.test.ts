/**
 * Turning a provider or socket failure into the card the transcript shows: a headline, a
 * status when the text names one, real links, and whether a retry could help.
 */

import { describe, expect, it } from "vitest";
import { consoleError } from "../../web/src/state/transcript/console-error.ts";

describe("consoleError headline", () => {
	it("names the status a provider refused with", () => {
		expect(consoleError("HTTP 401 Unauthorized: invalid api key").title).toBe("密钥无效或已过期 (401)");
		expect(consoleError("request failed with statusCode: 429").title).toBe("请求过于频繁，被限流 (429)");
		expect(consoleError('{"code": 402, "message": "insufficient balance"}').title).toBe("账户余额不足 (402)");
	});

	it("falls back to a generic failure above the table", () => {
		expect(consoleError("HTTP 418 from the provider").title).toBe("请求失败 (418)");
	});

	it("does not invent a status from an unrelated number", () => {
		const error = consoleError("tool exited with code 200 after 350 messages");
		expect(error.title).toBe("请求失败");
	});

	it("classifies a compaction failure, which has nothing to resend", () => {
		const error = consoleError("compaction failed: context too large");
		expect(error).toMatchObject({ title: "上下文压缩失败", kind: "compaction", retryable: false });
	});

	it("classifies a dead pi process as a connection failure", () => {
		expect(consoleError("pi process exited (code=1 signal=null): boom")).toMatchObject({
			title: "本机 pi 连接中断",
			kind: "connection",
		});
	});

	it("classifies an abort", () => {
		expect(consoleError("Request was aborted")).toMatchObject({ title: "请求已中止" });
	});
});

describe("consoleError retryable", () => {
	it("allows a retry for a status that can pass on its own", () => {
		for (const status of [408, 429, 500, 502, 503, 504, 529]) {
			expect(consoleError(`HTTP ${status} upstream`).retryable).toBe(true);
		}
	});

	it("refuses a retry for a request the provider rejected outright", () => {
		for (const status of [400, 401, 403, 404, 413, 422]) {
			expect(consoleError(`HTTP ${status} upstream`).retryable).toBe(false);
		}
	});

	it("allows a retry for a transport failure that names no status", () => {
		expect(consoleError("fetch failed: ECONNRESET").retryable).toBe(true);
		expect(consoleError("socket hang up").retryable).toBe(true);
		expect(consoleError("the request timed out").retryable).toBe(true);
	});

	it("refuses a retry for something it cannot place", () => {
		expect(consoleError("something odd happened").retryable).toBe(false);
	});
});

describe("consoleError detail and links", () => {
	it("lifts URLs out of the message and keeps them clickable", () => {
		const error = consoleError(
			"got 503 from https://api.example.com/v1/messages, see https://status.example.com.\nsecond line",
		);
		expect(error.links).toEqual(["https://api.example.com/v1/messages", "https://status.example.com"]);
		expect(error.detail).not.toContain("https://api.example.com");
	});

	it("keeps the raw message for the unfold control", () => {
		const raw = "HTTP 500\nstack line 1\nstack line 2";
		expect(consoleError(raw).raw).toBe(raw);
	});

	it("truncates a long gist to one readable line", () => {
		const error = consoleError(`HTTP 500 ${"x".repeat(500)}`);
		expect(error.detail?.length).toBeLessThanOrEqual(181);
		expect(error.detail?.endsWith("…")).toBe(true);
	});

	it("omits the detail when the message has no text left", () => {
		expect(consoleError("   ").detail).toBeUndefined();
	});
});
