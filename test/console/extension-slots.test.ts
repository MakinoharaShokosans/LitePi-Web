/**
 * What the console keeps when an extension writes instead of asking.
 *
 * pi's RPC mode emits `setStatus`, `setWidget`, `setTitle` and `set_editor_text` for the TUI's
 * decorations, plus `notify` for one-off news. The first four own a key until the extension
 * clears it, and the last is an event — folding them into one queue is what made a toast able
 * to stand in front of a question, and what made a burst of notifications need one click each.
 */

import { describe, expect, it } from "vitest";
import type { BootstrapPayload, PiEvent } from "../../web/src/api/types.ts";
import { consoleReducer, initialState } from "../../web/src/state/console-store.tsx";

function bootstrapPayload(): BootstrapPayload {
	return {
		project: { cwd: "/work", name: "work" },
		workspaces: [],
		projects: [],
		process: "running",
		state: null,
		models: [],
		thinkingLevels: ["off"],
		commands: [],
		stats: {
			sessionId: "s1",
			userMessages: 0,
			assistantMessages: 0,
			toolCalls: 0,
			toolResults: 0,
			totalMessages: 0,
			tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
			cost: 0,
		},
		messages: [],
		compactions: [],
	};
}

const painted = consoleReducer(initialState, { type: "hydrate", payload: bootstrapPayload() });
const fold = (events: PiEvent[], state = painted) => consoleReducer(state, { type: "apply_events", events });

describe("a notification", () => {
	it("is an event, not a dialog", () => {
		const state = fold([{ type: "extension_ui_request", id: "n1", method: "notify", message: "搜索完成" }]);
		expect(state.notices).toHaveLength(1);
		expect(state.notices[0]).toMatchObject({ message: "搜索完成", count: 1 });
		expect(state.extensions).toEqual([]);
	});

	it("folds a repeat into one row with a count", () => {
		const once = fold([{ type: "extension_ui_request", id: "n1", method: "notify", message: "重试中" }]);
		const twice = fold([{ type: "extension_ui_request", id: "n2", method: "notify", message: "重试中" }], once);
		expect(twice.notices).toHaveLength(1);
		expect(twice.notices[0]).toMatchObject({ message: "重试中", count: 2 });
	});

	it("keeps two different words apart", () => {
		const once = fold([{ type: "extension_ui_request", id: "n1", method: "notify", message: "甲" }]);
		const twice = fold([{ type: "extension_ui_request", id: "n2", method: "notify", message: "乙" }], once);
		expect(twice.notices.map((notice) => notice.message)).toEqual(["甲", "乙"]);
	});

	it("keeps the same words from another session apart", () => {
		const once = fold([{ type: "extension_ui_request", id: "n1", method: "notify", message: "完成", session: "/a" }]);
		const twice = fold([{ type: "extension_ui_request", id: "n2", method: "notify", message: "完成", session: "/b" }], once);
		expect(twice.notices).toHaveLength(2);
	});

	it("shows at most four, and an info row is what gives way", () => {
		let state = fold([{ type: "extension_ui_request", id: "w1", method: "notify", message: "警告", notifyType: "warning" }]);
		for (let index = 0; index < 5; index += 1) {
			state = fold([{ type: "extension_ui_request", id: `i${index}`, method: "notify", message: `第 ${index} 条` }], state);
		}
		expect(state.notices).toHaveLength(4);
		// The warning is the one a reader must not miss, so it is never the row that goes.
		expect(state.notices.some((notice) => notice.notifyType === "warning")).toBe(true);
		expect(state.notices.map((notice) => notice.message)).not.toContain("第 0 条");
	});

	it("goes away when it is dismissed", () => {
		const once = fold([{ type: "extension_ui_request", id: "n1", method: "notify", message: "完成" }]);
		expect(consoleReducer(once, { type: "dismiss_notice", id: "n1" }).notices).toEqual([]);
	});
});

describe("a keyed slot", () => {
	it("replaces itself for the same key", () => {
		const first = fold([{ type: "extension_ui_request", id: "s1", method: "setStatus", statusKey: "subagents", statusText: "2 running" }]);
		const second = fold([{ type: "extension_ui_request", id: "s2", method: "setStatus", statusKey: "subagents", statusText: "1 running" }], first);
		expect(second.extensionStatus).toEqual({ subagents: "1 running" });
	});

	it("holds several keys at once", () => {
		const first = fold([{ type: "extension_ui_request", id: "s1", method: "setStatus", statusKey: "a", statusText: "1" }]);
		const second = fold([{ type: "extension_ui_request", id: "s2", method: "setStatus", statusKey: "b", statusText: "2" }], first);
		expect(second.extensionStatus).toEqual({ a: "1", b: "2" });
	});

	it("is removed when the extension writes nothing", () => {
		// Both spellings mean the line is done: pi sends `undefined` for `setStatus(key)`, and an
		// extension that writes "" means the same thing.
		const once = fold([{ type: "extension_ui_request", id: "s1", method: "setStatus", statusKey: "a", statusText: "1" }]);
		expect(fold([{ type: "extension_ui_request", id: "s2", method: "setStatus", statusKey: "a" }], once).extensionStatus).toEqual({});
		expect(
			fold([{ type: "extension_ui_request", id: "s3", method: "setStatus", statusKey: "a", statusText: "  " }], once)
				.extensionStatus,
		).toEqual({});
	});

	it("keeps a widget's lines under its own key", () => {
		const once = fold([
			{ type: "extension_ui_request", id: "w1", method: "setWidget", widgetKey: "subagents", widgetLines: ["甲 运行中", "乙 完成"] },
		]);
		expect(once.extensionWidgets).toEqual({ subagents: ["甲 运行中", "乙 完成"] });

		const cleared = fold([{ type: "extension_ui_request", id: "w2", method: "setWidget", widgetKey: "subagents" }], once);
		expect(cleared.extensionWidgets).toEqual({});
	});

	it("titles the page, and hands it back when the title is empty", () => {
		const titled = fold([{ type: "extension_ui_request", id: "t1", method: "setTitle", title: "planning · 3 tasks" }]);
		expect(titled.extensionTitle).toBe("planning · 3 tasks");
		const cleared = fold([{ type: "extension_ui_request", id: "t2", method: "setTitle", title: "" }], titled);
		expect(cleared.extensionTitle).toBeNull();
	});

	it("replaces the draft, because pi's editor is the composer here", () => {
		const typed = consoleReducer(painted, { type: "set_draft", draft: "我自己写的" });
		const pasted = fold([{ type: "extension_ui_request", id: "e1", method: "set_editor_text", text: "扩展贴进来的" }], typed);
		expect(pasted.draft).toBe("扩展贴进来的");
	});

	it("is cleared by a repaint, because a slot belongs to the session on screen", () => {
		const written = fold([
			{ type: "extension_ui_request", id: "s1", method: "setStatus", statusKey: "a", statusText: "1" },
			{ type: "extension_ui_request", id: "w1", method: "setWidget", widgetKey: "b", widgetLines: ["x"] },
			{ type: "extension_ui_request", id: "t1", method: "setTitle", title: "标题" },
			{ type: "extension_ui_request", id: "n1", method: "notify", message: "完成" },
		]);
		const repainted = consoleReducer(written, { type: "hydrate", payload: bootstrapPayload() });
		expect(repainted.extensionStatus).toEqual({});
		expect(repainted.extensionWidgets).toEqual({});
		expect(repainted.extensionTitle).toBeNull();
		expect(repainted.notices).toEqual([]);
	});
});
