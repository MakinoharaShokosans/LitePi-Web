/**
 * @vitest-environment jsdom
 *
 * One turn, drawn.
 *
 * Every bug this console has shipped in its transcript was a *rendering* bug: the state was
 * right and the DOM was wrong. A fold was stacked above the conversation instead of drawn where
 * it happened, a fold disappeared inside the row that counted the work it interrupted, a turn of
 * prose was folded into a line claiming zero steps, a prompt of pictures was drawn as a question
 * row holding nothing. The state tests could not see any of it — they assert the entries a turn
 * holds, not what a reader gets — so the shapes below are asserted against the DOM itself.
 */

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import type { TimelineEntry, ToolCallView, Turn } from "../../web/src/api/types.ts";
import { TurnBlock } from "../../web/src/features/stream/turn/TurnBlock.tsx";
import {
	ConsoleContext,
	type ConsoleContextValue,
	initialState,
} from "../../web/src/state/console-store.tsx";

// React only narrates warnings out of act() when the test environment says it may.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const thinking = (text: string, index: number): TimelineEntry => ({
	id: `t_thinking_${index}`,
	kind: "thinking",
	text,
});
const prose = (text: string, index: number): TimelineEntry => ({
	id: `t_markdown_${index}`,
	kind: "markdown",
	text,
});
const fold = (state: "running" | "done"): TimelineEntry => ({
	id: "t_compaction",
	kind: "compaction",
	reason: "history",
	state,
	...(state === "done" ? { tokensBefore: 41_200, tokensAfter: 9_800, summary: "## 摘要\n\n早先的对话" } : {}),
});

function turnOf(entries: TimelineEntry[], overrides: Partial<Turn> = {}): Turn {
	return {
		id: "turn_1",
		index: 1,
		userPrompt: "把首页的性能问题查清楚",
		entries,
		status: "done",
		elapsedMs: 0,
		startedAt: 0,
		...overrides,
	};
}

interface Painted {
	text: () => string;
	query: (selector: string) => HTMLElement | null;
	count: (selector: string) => number;
	done: () => void;
}

/**
 * The console a row reads its display settings from.
 *
 * A turn block is rendered on its own here, so the one thing it takes from the console-wide
 * context — how loudly reasoning shows — is supplied instead of mocked: the rows under test are
 * the ones this file asserts on, and nothing below them is replaced.
 */
const consoleValue = { state: initialState } as unknown as ConsoleContextValue;

function paint(turn: Turn, options: { deliveryOnly?: boolean; running?: boolean } = {}): Painted {
	const container = document.createElement("div");
	const root = createRoot(container);
	act(() => {
		root.render(
			createElement(ConsoleContext.Provider, { value: consoleValue }, createElement(TurnBlock, {
				turn,
				deliveryOnly: options.deliveryOnly ?? false,
				now: 0,
				running: options.running ?? false,
				onFork: () => undefined,
				onResend: () => undefined,
				onShowDiff: () => undefined,
				onRevert: () => undefined,
			})),
		);
	});
	return {
		text: () => (container.textContent ?? "").replace(/\s+/g, " "),
		query: (selector) => container.querySelector<HTMLElement>(selector),
		count: (selector) => container.querySelectorAll(selector).length,
		done: () => act(() => root.unmount()),
	};
}

const PROMPT_BOX = '[class*="_userPromptBox_"]';

describe("turn work disclosure", () => {
	it("keeps sent images visible in the question and opens them in a dialog", () => {
		const painted = paint(turnOf([], {
			userPrompt: "看这张图",
			promptImages: [{ data: "aGVsbG8=", mimeType: "image/png", name: "图片 1" }],
		}));
		const preview = painted.query('button[aria-label="查看提问中的图片 1"]');
		expect(preview).not.toBeNull();
		act(() => preview?.click());
		expect(document.querySelector('[role="dialog"] img[alt="图片 1"]')).not.toBeNull();
		painted.done();
	});

	it("animates the ellipsis while leaving the in-flight tool visible", () => {
		const tool = (id: string, status: ToolCallView["status"]): TimelineEntry => ({
			id,
			kind: "tool",
			tool: { id, name: "bash", summary: `echo ${id}`, argumentsText: "{}", output: "", status },
		});
		const painted = paint(turnOf([tool("done", "ok"), tool("done-2", "ok"), tool("done-3", "ok"), tool("current", "running")], { status: "streaming" }));
		expect(painted.query('button[class*="clusterToggle"][data-animating="true"]')).not.toBeNull();
		expect(painted.text()).toContain("echo current");
		expect(painted.query('button[aria-label="展开 3 项隐藏工作"]')).not.toBeNull();
		painted.done();
	});

	it("hides all three completed calls until the ellipsis is opened", () => {
		const entries: TimelineEntry[] = [0, 1, 2].map((index) => ({
			id: `tool_${index}`,
			kind: "tool",
			tool: {
				id: `tool_${index}`,
				name: "bash",
				summary: `echo hidden_${index}`,
				argumentsText: "{}",
				output: "",
				status: "ok",
			},
		}));
		const painted = paint(turnOf(entries));
		expect(painted.count('button[aria-label="展开 3 项隐藏工作"]')).toBe(1);
		expect(painted.text()).not.toContain("hidden_0");
		expect(painted.text()).not.toContain("hidden_1");
		expect(painted.text()).not.toContain("hidden_2");
		act(() => painted.query('button[aria-label="展开 3 项隐藏工作"]')?.click());
		expect(painted.text()).toContain("hidden_0");
		expect(painted.text()).toContain("hidden_1");
		expect(painted.text()).toContain("hidden_2");
		painted.done();
	});

	it("does not nest ellipses when an older turn is folded", () => {
		const entries = Array.from({ length: 8 }, (_, index) => thinking(`工作 ${index}`, index));
		entries.push(prose("最终答案", 9));
		const painted = paint(turnOf(entries), { deliveryOnly: true });
		expect(painted.count('button[class*="clusterToggle"]')).toBe(1);
		act(() => painted.query('button[class*="clusterToggle"]')?.click());
		expect(painted.count('button[class*="clusterToggle"]')).toBe(1);
		painted.done();
	});

	it("keeps the question and answer visible while past work is toggled", () => {
		const painted = paint(turnOf([thinking("执行过程", 0), prose("最终回复", 1)]), { deliveryOnly: true });
		const toggle = painted.query('button[aria-expanded="false"]');
		expect(toggle).not.toBeNull();
		expect(painted.text()).toContain("把首页的性能问题查清楚");
		expect(painted.text()).toContain("最终回复");
		expect(painted.text()).not.toContain("执行过程");
		act(() => toggle?.click());
		expect(painted.text()).toContain("思考过程");
		expect(painted.text()).toContain("把首页的性能问题查清楚");
		expect(painted.text()).toContain("最终回复");
		act(() => toggle?.click());
		expect(painted.text()).not.toContain("执行过程");
		expect(painted.text()).toContain("最终回复");
		painted.done();
	});

	it("keeps the newest turn open", () => {
		const painted = paint(turnOf([thinking("正在检查", 0), prose("最终回复", 1)]));
		expect(painted.text()).toContain("把首页的性能问题查清楚");
		expect(painted.text()).toContain("思考过程");
		expect(painted.text()).toContain("最终回复");
		painted.done();
	});
});

describe("a fold inside a turn", () => {
	it("is drawn between the two steps it interrupted", () => {
		// pi wrote the fold between these two messages, so that is where a reader must find it:
		// drawn at the end of the turn it would date the fold to after the work it replaced.
		const painted = paint(turnOf([thinking("查一遍首屏", 0), fold("done"), prose("改成先画文件", 1)]));

		const text = painted.text();
		expect(text.indexOf("查一遍首屏")).toBeLessThan(text.indexOf("压缩完毕"));
		expect(text.indexOf("压缩完毕")).toBeLessThan(text.indexOf("改成先画文件"));
		painted.done();
	});

	it("says it is folding, and offers no summary yet", () => {
		const painted = paint(turnOf([prose("先干活", 0), fold("running")]), { running: true });

		const text = painted.text();
		expect(text).toContain("压缩中");
		expect(text).not.toContain("点击查看");
		// A wait is a status a reader can hear, and it is the only spinner on the transcript.
		expect(painted.query('[role="status"]')).not.toBeNull();
		painted.done();
	});

	it("survives the folding of the turn it sits in", () => {
		// A past turn is read for what it delivered, so its work folds away — but a fold is not
		// work: the row that says how much work it took must not swallow the row that says where
		// the context was replaced.
		const painted = paint(turnOf([thinking("想了很久 1", 0), thinking("想了很久 2", 1), thinking("想了很久 3", 2), prose("答案", 3), fold("done")]), {
			deliveryOnly: true,
		});

		const ellipsis = painted.query('button[aria-label="展开 3 项隐藏工作"]');
		expect(ellipsis).not.toBeNull();
		act(() => ellipsis?.click());
		expect(painted.query('button[aria-label="收起隐藏的工作过程"][aria-expanded="true"]')).not.toBeNull();
		expect(painted.text()).toContain("思考过程");
		expect(painted.text()).toContain("压缩完毕");
		painted.done();
	});

	it("does not fold prose into a row claiming zero steps", () => {
		const painted = paint(turnOf([thinking("只有想法", 0), prose("和一个答复", 1)]), { deliveryOnly: true });

		expect(painted.text()).not.toContain("本轮 0 步");
		expect(painted.text()).toContain("和一个答复");
		painted.done();
	});
});

describe("the question a turn is numbered by", () => {
	it("is drawn above the work, under the number", () => {
		const painted = paint(turnOf([prose("答复", 0)], { index: 3 }));

		expect(painted.query(PROMPT_BOX)?.textContent).toBe("把首页的性能问题查清楚");
		const text = painted.text();
		expect(text.indexOf("把首页的性能问题查清楚")).toBeLessThan(text.indexOf("完成"));
		expect(text.indexOf("完成")).toBeLessThan(text.indexOf("答复"));
		expect(text).not.toMatch(/#\d+/);
		painted.done();
	});

	it("says a prompt was pictures when it carried no words", () => {
		const painted = paint(turnOf([prose("答复", 0)], { userPrompt: "[2 张图片]" }));

		expect(painted.query(PROMPT_BOX)?.textContent).toBe("[2 张图片]");
		painted.done();
	});

	it("draws no question row when the turn continues one", () => {
		// A page can begin inside a turn; the fragment above it continues the turn before, so it
		// has no question of its own — and an empty box would read as one that was never asked.
		const painted = paint(turnOf([prose("接着写", 0)], { userPrompt: "" }));

		expect(painted.count(PROMPT_BOX)).toBe(0);
		expect(painted.text()).toContain("接着写");
		painted.done();
	});

	it("marks a turn that is still running as running", () => {
		const painted = paint(turnOf([prose("半句", 0)], { status: "streaming" }), { running: true });

		expect(painted.text()).toContain("推理中");
		expect(painted.text()).toContain("推理执行中");
		painted.done();
	});
});

describe("a fold that is the whole page above it", () => {
	it("draws the fold and no turn number, because it is not a turn", () => {
		const painted = paint({
			id: "turn_compaction",
			index: 0,
			userPrompt: "",
			entries: [fold("done")],
			status: "done",
			elapsedMs: 0,
			startedAt: 0,
		});

		expect(painted.text()).toContain("压缩完毕");
		expect(painted.text()).not.toContain("#0");
		painted.done();
	});
});
