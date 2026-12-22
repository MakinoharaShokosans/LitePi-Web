/**
 * Rebuilding the transcript from pi's message history, which is what every bootstrap and
 * every session switch goes through.
 */

import { describe, expect, it } from "vitest";
import type { PiMessage } from "../../web/src/api/types.ts";
import {
	applyToolResult,
	textFromContent,
	toolEntry,
	toolOutputText,
	summaryOfView,
	toolSummary,
	turnsFromMessages,
} from "../../web/src/state/transcript/wire.ts";

const user = (text: string): PiMessage => ({ role: "user", content: text, timestamp: 1 });
const assistant = (
	content: Extract<PiMessage, { role: "assistant" }>["content"],
	extra: Partial<Extract<PiMessage, { role: "assistant" }>> = {},
): PiMessage => ({ role: "assistant", content, timestamp: 2, ...extra });
const toolResult = (callId: string, text: string, isError?: boolean): PiMessage => ({
	role: "toolResult",
	toolCallId: callId,
	toolName: "read",
	content: [{ type: "text", text }],
	timestamp: 3,
	...(isError === true ? { isError } : {}),
});

describe("textFromContent", () => {
	it("joins the text blocks of a structured message", () => {
		expect(
			textFromContent([
				{ type: "text", text: "one" },
				{ type: "image", mimeType: "image/png" },
				{ type: "text", text: "two" },
			]),
		).toBe("one\ntwo");
	});

	it("passes a plain string through and treats a missing body as empty", () => {
		expect(textFromContent("plain")).toBe("plain");
		expect(textFromContent([])).toBe("");
		expect(textFromContent(undefined)).toBe("");
	});
});

describe("the summary of a call with a structured view", () => {
	it("names the agent and the label instead of the arguments JSON", () => {
		expect(summaryOfView({ kind: "subagent", agent: "reviewer", label: "审查侧栏", task: "t", background: false })).toBe(
			"reviewer · 审查侧栏",
		);
	});

	it("falls back to the agent alone when the call was not labelled", () => {
		expect(summaryOfView({ kind: "subagent", agent: "reviewer", task: "t", background: false })).toBe("reviewer");
	});

	it("lists web queries on one line", () => {
		expect(summaryOfView({ kind: "search", queries: ["甲", "乙"] })).toBe("甲 · 乙");
	});

	it("counts a diagnostics sweep's targets instead of printing them all", () => {
		expect(
			summaryOfView({ kind: "diagnostics", source: "lsp", scope: "paths", mode: "full", paths: ["a.ts", "b.ts"] }),
		).toBe("lsp · paths · full · 2 个目标");
	});

	it("has nothing to say about a diff or a command, because the fallback already does", () => {
		expect(summaryOfView({ kind: "command", command: "ls" })).toBeUndefined();
		expect(summaryOfView({ kind: "write", path: "a.ts", content: "" })).toBeUndefined();
	});
});

describe("toolSummary and toolOutputText", () => {
	it("summarizes a call by the first argument worth showing", () => {
		expect(toolSummary({ command: "ls -la" })).toBe("ls -la");
		expect(toolSummary({ filePath: "src/a.ts" })).toBe("src/a.ts");
		expect(toolSummary({ pattern: "foo" })).toBe("foo");
	});

	it("prefers the command when a call carries both", () => {
		// The order is command, filePath, path, pattern, query, url.
		expect(toolSummary({ command: "ls", filePath: "src/a.ts" })).toBe("ls");
	});

	it("truncates a long summary", () => {
		const summary = toolSummary({ command: "x".repeat(200) });
		expect(summary).toHaveLength(123);
		expect(summary.endsWith("...")).toBe(true);
	});

	it("falls back to the arguments as JSON", () => {
		expect(toolSummary({ unknown: 1 })).toBe('{\n  "unknown": 1\n}');
	});

	it("unwraps a tool result's content blocks", () => {
		expect(toolOutputText({ content: [{ type: "text", text: "output" }] })).toBe("output");
		expect(toolOutputText("plain")).toBe("plain");
		expect(toolOutputText(undefined)).toBe("");
		expect(toolOutputText({})).toBe("");
	});
});

describe("toolEntry", () => {
	it("carries the structured view and the paths for a tool worth rendering", () => {
		const entry = toolEntry("t1", "edit", { path: "a.ts", oldText: "a", newText: "b" }, "running");
		expect(entry).toMatchObject({ id: "t1", name: "edit", status: "running", paths: ["a.ts"] });
		expect(entry.view).toMatchObject({ kind: "edit" });
	});

	it("keeps the JSON alone when there is no structured view", () => {
		const entry = toolEntry("t2", "grep", { pattern: "foo" }, "ok");
		expect(entry.view).toBeUndefined();
		expect(entry.paths).toBeUndefined();
		expect(entry.argumentsText).toContain('"pattern": "foo"');
	});
});

describe("turnsFromMessages", () => {
	it("starts a turn per user message and numbers them", () => {
		const turns = turnsFromMessages([
			user("first"),
			assistant([{ type: "text", text: "one" }]),
			user("second"),
			assistant([{ type: "text", text: "two" }]),
		]);
		expect(turns).toHaveLength(2);
		expect(turns.map((turn) => [turn.index, turn.userPrompt, turn.status])).toEqual([
			[1, "first", "done"],
			[2, "second", "done"],
		]);
	});

	it("keeps thinking, text and tool calls in the order they arrived", () => {
		const turns = turnsFromMessages([
			user("go"),
			assistant([
				{ type: "thinking", thinking: "hmm" },
				{ type: "text", text: "doing it" },
				{ type: "toolCall", id: "t1", name: "read", arguments: { path: "a.ts" } },
			]),
		]);
		expect(turns[0]?.entries.map((entry) => entry.kind)).toEqual(["thinking", "markdown", "tool"]);
	});

	it("drops redacted and empty thinking, and blank text", () => {
		const turns = turnsFromMessages([
			user("go"),
			assistant([
				{ type: "thinking", thinking: "hidden", redacted: true },
				{ type: "thinking", thinking: "" },
				{ type: "text", text: "   " },
			]),
		]);
		expect(turns[0]?.entries).toEqual([]);
	});

	it("attaches a tool result to the call that asked for it", () => {
		const turns = turnsFromMessages([
			user("go"),
			assistant([{ type: "toolCall", id: "t1", name: "read", arguments: { path: "a.ts" } }]),
			toolResult("t1", "file body"),
			toolResult("unknown", "orphan"),
		]);
		const tool = turns[0]?.entries[0];
		expect(tool?.kind === "tool" && tool.tool.output).toBe("file body");
		expect(tool?.kind === "tool" && tool.tool.status).toBe("ok");
	});

	it("marks a failed tool result as an error", () => {
		const turns = turnsFromMessages([
			user("go"),
			assistant([{ type: "toolCall", id: "t1", name: "read", arguments: { path: "a.ts" } }]),
			toolResult("t1", "no such file", true),
		]);
		const tool = turns[0]?.entries[0];
		expect(tool?.kind === "tool" && tool.tool.status).toBe("error");
	});

	it("renders a bash execution entry", () => {
		const turns = turnsFromMessages([
			user("go"),
			{ role: "bashExecution", command: "make", output: "built", exitCode: 0, timestamp: 4 },
		]);
		expect(turns[0]?.entries[0]).toMatchObject({ kind: "bash", command: "make", output: "built", exitCode: 0 });
	});

	it("records the model that answered", () => {
		const turns = turnsFromMessages([user("go"), assistant([{ type: "text", text: "hi" }], { model: "x/y" })]);
		expect(turns[0]?.model).toBe("x/y");
	});

	it("survives a message before any prompt, which a resumed session can hold", () => {
		const turns = turnsFromMessages([assistant([{ type: "text", text: "unprompted" }])]);
		expect(turns).toHaveLength(1);
		expect(turns[0]?.userPrompt).toBe("");
		expect(turns[0]?.entries).toHaveLength(1);
	});
});

describe("applyToolResult", () => {
	it("leaves a result with no matching call alone", () => {
		const tools = new Map();
		applyToolResult(tools, { role: "toolResult", toolCallId: "missing", toolName: "read", content: [], timestamp: 1 });
		expect(tools.size).toBe(0);
	});
});

describe("compaction seams in a replayed history", () => {
	const prompt = (text: string, at: number): PiMessage => ({ role: "user", content: text, timestamp: at });

	it("puts a seam on the last turn written before it", () => {
		const turns = turnsFromMessages([prompt("第一问", 1000), prompt("第二问", 5000)], [
			{ at: 3000, offset: 1, summary: "第一个问题折叠了", tokensBefore: 900 },
		]);
		expect(turns).toHaveLength(2);
		expect(turns[0]?.entries).toMatchObject([{ kind: "compaction", summary: "第一个问题折叠了", tokensBefore: 900 }]);
		expect(turns[1]?.entries).toEqual([]);
	});

	it("puts a seam that predates every surviving turn above the first one", () => {
		const turns = turnsFromMessages([prompt("只剩这一问", 5000)], [
			{ at: 1000, offset: 0, summary: "更早的对话" },
		]);
		// Above it, as its own prompt-less block: the fold came before that message was written,
		// so drawing it inside the turn would date the fold to after the question.
		expect(turns).toHaveLength(2);
		expect(turns[0]).toMatchObject({ userPrompt: "", entries: [{ kind: "compaction", summary: "更早的对话" }] });
		expect(turns[1]).toMatchObject({ userPrompt: "只剩这一问", entries: [] });
	});

	it("numbers turns from an offset when the page starts mid-conversation", () => {
		const turns = turnsFromMessages([prompt("第 27 问", 2000)], [], 26);
		expect(turns.map((turn) => turn.index)).toEqual([27]);
		expect(turns[0]?.id).toBe("turn_27");
	});

	it("says a prompt was pictures when it carried no words", () => {
		// A pasted screenshot is a user message with an empty text block and an image. Drawn from
		// its text alone the turn had no question at all, so the work below it looked like it
		// belonged to nothing — and the fold it followed had already taken the question it did have.
		const pasted: PiMessage = {
			role: "user",
			content: [
				{ type: "text", text: "" },
				{ type: "image", mimeType: "image/png", data: "aGVsbG8=" },
				{ type: "image", mimeType: "image/jpeg", data: "d29ybGQ=" },
			],
			timestamp: 1000,
		};

		const turns = turnsFromMessages([pasted, assistant([{ type: "text", text: "看图" }])], []);

		expect(turns).toHaveLength(1);
		expect(turns[0]?.userPrompt).toBe("[2 张图片]");
		expect(turns[0]?.promptImages).toEqual([
			{ data: "aGVsbG8=", mimeType: "image/png", name: "图片 2" },
			{ data: "d29ybGQ=", mimeType: "image/jpeg", name: "图片 3" },
		]);
		expect(turns[0]?.index).toBe(1);
	});

	it("opens no turn for a user message that says nothing and attaches nothing", () => {
		const empty: PiMessage = { role: "user", content: [{ type: "text", text: "  " }], timestamp: 1000 };
		const asked = prompt("真问题", 2000);

		const turns = turnsFromMessages([empty, asked, assistant([{ type: "text", text: "回答" }])], []);

		// One turn, numbered one: the bookkeeping message neither opened a turn of its own nor
		// moved the numbering, so the question a reader asked is still `#1`.
		expect(turns).toHaveLength(1);
		expect(turns[0]?.userPrompt).toBe("真问题");
		expect(turns[0]?.index).toBe(1);
		expect(turns[0]?.entries.map((entry) => entry.kind)).toEqual(["markdown"]);
	});

	it("keeps a session without compactions exactly as it was", () => {
		const messages = [prompt("只有一问", 1000)];
		expect(turnsFromMessages(messages, [])).toEqual(turnsFromMessages(messages));
	});
});
