/**
 * Decomposes a failure message into something a person can act on: a Chinese headline,
 * the status code when there is one, real links, and whether retrying could help.
 *
 * pi hands over whatever the provider or the socket said, verbatim. Long URLs inside
 * that text used to wrap mid-character with no way to click them, and every failure
 * looked the same; this module is the one place that reads that text.
 */

import type { ConsoleError } from "../../api/types.ts";

/** Statuses worth another attempt without changing anything. */
const RETRYABLE_STATUS = new Set([408, 409, 425, 429, 500, 502, 503, 504, 529]);

const STATUS_TITLES: Record<number, string> = {
	400: "请求被供应商拒绝",
	401: "密钥无效或已过期",
	402: "账户余额不足",
	403: "没有访问这个模型的权限",
	404: "端点或模型不存在",
	408: "请求超时",
	413: "请求体过大",
	422: "请求格式不被接受",
	429: "请求过于频繁，被限流",
	500: "供应商内部错误",
	502: "供应商网关错误",
	503: "供应商暂不可用",
	504: "供应商网关超时",
	529: "供应商过载",
};

const URL_PATTERN = /https?:\/\/[^\s"'<>)\]]+/g;
/** Trailing punctuation belongs to the sentence, not the URL. */
const URL_TAIL = /[.,;:!?]+$/;

/** The HTTP status a message names, however it spells it. */
function statusOf(text: string): number | undefined {
	const patterns = [
		/\b(?:HTTP|status(?:Code)?|code)\b["'\s:=]*(\d{3})\b/i,
		/\b(\d{3})\b[^\d]{0,20}(?:Bad Request|Unauthorized|Forbidden|Not Found|Too Many Requests|Internal Server Error)/i,
		/^\s*(\d{3})\b/,
		/\b(\d{3})\s*[:(]/,
	];
	for (const pattern of patterns) {
		const match = pattern.exec(text);
		if (match?.[1] !== undefined) {
			const status = Number.parseInt(match[1], 10);
			if (status >= 400 && status <= 599) return status;
		}
	}
	return undefined;
}

/** True for the failures a person can fix by pressing 重试. */
function isTransient(kind: string, status: number | undefined): boolean {
	if (status !== undefined) return RETRYABLE_STATUS.has(status);
	return /timeout|timed out|ECONNRESET|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|socket hang up|network|fetch failed|overloaded/i.test(
		kind,
	);
}

/** Splits a message into its URLs and a one-line gist without them. */
function linksOf(text: string): { links: string[]; gist: string } {
	const links: string[] = [];
	for (const match of text.match(URL_PATTERN) ?? []) {
		const link = match.replace(URL_TAIL, "");
		if (link.length > 8 && !links.includes(link)) links.push(link);
	}
	const gist = text
		.replace(URL_PATTERN, "…")
		.split("\n")
		.map((line) => line.trim())
		.find((line) => line.length > 0);
	return { links, gist: gist === undefined ? "" : gist.length > 180 ? `${gist.slice(0, 180)}…` : gist };
}

export function consoleError(raw: string): ConsoleError {
	const text = raw.trim();
	const status = statusOf(text);
	const { links, gist } = linksOf(text);
	const retryable = isTransient(text, status);

	const compacting = /compact|summar/i.test(text);
	let title: string;
	if (compacting) {
		title = "上下文压缩失败";
	} else if (status !== undefined) {
		title = `${STATUS_TITLES[status] ?? "请求失败"} (${status})`;
	} else if (/pi process exited|bridge|socket closed|not connected/i.test(text)) {
		title = "本机 pi 连接中断";
	} else if (/abort|cancel/i.test(text)) {
		title = "请求已中止";
	} else {
		title = "请求失败";
	}

	return {
		title,
		...(gist.length > 0 ? { detail: gist } : {}),
		links,
		raw: text,
		retryable: compacting ? false : retryable,
		kind: compacting ? "compaction" : /pi process exited|bridge|socket closed|not connected/i.test(text) ? "connection" : "request",
	};
}
