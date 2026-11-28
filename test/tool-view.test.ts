/**
 * How a tool call's raw arguments become what the transcript renders: the diff for an
 * edit, the written text, the command, and the paths a turn reports changing.
 */

import { describe, expect, it } from "vitest";
import { isReadOnlyTool, toolArgumentView, toolPaths } from "../web/src/state/tool-view.ts";

describe("toolArgumentView", () => {
	it("turns an edit into its replaced and inserted hunks", () => {
		const view = toolArgumentView("edit", {
			path: "src/a.ts",
			edits: [
				{ oldText: "old line", newText: "new line" },
				{ oldText: "second", newText: "third", extra: "ignored" },
			],
		});
		expect(view).toEqual({
			kind: "edit",
			path: "src/a.ts",
			hunks: [
				{ old: "old line", new: "new line" },
				{ old: "second", new: "third" },
			],
		});
	});

	it("reads the single-hunk shape older sessions stored", () => {
		expect(toolArgumentView("edit", { path: "a.ts", oldText: "a", newText: "b" })).toMatchObject({
			kind: "edit",
			hunks: [{ old: "a", new: "b" }],
		});
	});

	it("accepts every path key pi's tools use", () => {
		for (const key of ["path", "filePath", "file_path"]) {
			expect(toolArgumentView("edit", { [key]: "a.ts", oldText: "a", newText: "b" })).toMatchObject({
				path: "a.ts",
			});
		}
	});

	it("falls back to plain arguments when the edit shape is incomplete", () => {
		expect(toolArgumentView("edit", { path: "a.ts", edits: [] })).toBeUndefined();
		expect(toolArgumentView("edit", { oldText: "a", newText: "b" })).toBeUndefined();
		expect(toolArgumentView("edit", { path: "a.ts", edits: [{ oldText: "a" }] })).toBeUndefined();
	});

	it("turns a write into its content", () => {
		expect(toolArgumentView("write", { path: "a.ts", content: "hello" })).toEqual({
			kind: "write",
			path: "a.ts",
			content: "hello",
		});
		expect(toolArgumentView("write", { filePath: "a.ts" })).toBeUndefined();
	});

	it("turns bash and powershell into their command", () => {
		expect(toolArgumentView("bash", { command: "ls -la" })).toEqual({ kind: "command", command: "ls -la" });
		expect(toolArgumentView("powershell", { command: "Get-ChildItem" })).toEqual({
			kind: "command",
			command: "Get-ChildItem",
		});
		expect(toolArgumentView("bash", { command: 42 })).toBeUndefined();
	});

	it("has no structured view for a tool it does not know", () => {
		expect(toolArgumentView("read", { path: "a.ts" })).toBeUndefined();
		expect(toolArgumentView("bash", "ls")).toBeUndefined();
		expect(toolArgumentView("bash", null)).toBeUndefined();
		expect(toolArgumentView("bash", ["ls"])).toBeUndefined();
	});
});

describe("toolPaths", () => {
	it("reports the path a mutating call named", () => {
		expect(toolPaths("edit", { path: "a.ts" })).toEqual(["a.ts"]);
		expect(toolPaths("write", { filePath: "b.ts" })).toEqual(["b.ts"]);
		expect(toolPaths("read", { path: "c.ts" })).toEqual(["c.ts"]);
	});

	it("reports nothing for a call that names no file", () => {
		expect(toolPaths("bash", { command: "ls" })).toEqual([]);
		expect(toolPaths("read", {})).toEqual([]);
		expect(toolPaths("read", "a.ts")).toEqual([]);
	});
});

describe("isReadOnlyTool", () => {
	it("marks the calls the transcript may fold together", () => {
		for (const name of ["read", "grep", "find", "ls"]) expect(isReadOnlyTool(name)).toBe(true);
	});

	it("keeps a call that changes something out of a folded run", () => {
		for (const name of ["edit", "write", "bash", "unknown"]) expect(isReadOnlyTool(name)).toBe(false);
	});
});
