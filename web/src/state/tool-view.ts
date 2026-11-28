/**
 * Turns a tool call's raw arguments into what the transcript renders: a diff for `edit`,
 * the written text for `write`, the command for `bash`, and the paths a turn touched.
 *
 * Arguments arrive as `unknown` from pi's socket, so every field is checked here and
 * nothing else is trusted; a shape this module does not recognise simply keeps the JSON.
 */

import type { ToolArgumentView } from "../api/types.ts";

/** Tools whose calls are reads: the transcript folds a run of them into one row. */
const READ_ONLY_TOOLS = new Set(["read", "grep", "glob", "find", "ls", "search"]);

/** Every argument name pi's tools use for a file path. */
const PATH_KEYS = ["path", "filePath", "file_path"] as const;

export function isReadOnlyTool(name: string): boolean {
	return READ_ONLY_TOOLS.has(name);
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
	if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
	return value as Record<string, unknown>;
}

function pathOf(args: Record<string, unknown>): string | undefined {
	for (const key of PATH_KEYS) {
		const value = args[key];
		if (typeof value === "string" && value.length > 0) return value;
	}
	return undefined;
}

function hunksOf(args: Record<string, unknown>): { old: string; new: string }[] {
	const hunks: { old: string; new: string }[] = [];
	if (Array.isArray(args.edits)) {
		for (const item of args.edits) {
			const edit = asRecord(item);
			if (edit === undefined) continue;
			if (typeof edit.oldText === "string" && typeof edit.newText === "string") {
				hunks.push({ old: edit.oldText, new: edit.newText });
			}
		}
	}
	// Older sessions stored a single replacement at the top level.
	if (hunks.length === 0 && typeof args.oldText === "string" && typeof args.newText === "string") {
		hunks.push({ old: args.oldText, new: args.newText });
	}
	return hunks;
}

/** The structured view of one call, or `undefined` when the JSON is all there is. */
export function toolArgumentView(name: string, args: unknown): ToolArgumentView | undefined {
	const record = asRecord(args);
	if (record === undefined) return undefined;

	if (name === "edit") {
		const path = pathOf(record);
		const hunks = hunksOf(record);
		if (path === undefined || hunks.length === 0) return undefined;
		return { kind: "edit", path, hunks };
	}

	if (name === "write") {
		const path = pathOf(record);
		const content = record.content;
		if (path === undefined || typeof content !== "string") return undefined;
		return { kind: "write", path, content };
	}

	if (name === "bash" || name === "powershell") {
		const command = record.command;
		if (typeof command !== "string") return undefined;
		return { kind: "command", command };
	}

	return undefined;
}

/** The file paths a call named, deduplicated, so a turn can list what it touched. */
export function toolPaths(name: string, args: unknown): string[] {
	if (name !== "edit" && name !== "write" && name !== "read") return [];
	const record = asRecord(args);
	if (record === undefined) return [];
	const path = pathOf(record);
	return path === undefined ? [] : [path];
}
