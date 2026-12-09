/**
 * @vitest-environment jsdom
 *
 * The rail's shape without a renderer: which rows the filter keeps, which groups are open,
 * which group a row menu belongs to, where that menu lands, and which directories are worth
 * offering as a shortcut.
 *
 * These rules decide what a reader can find. A filter that hides a matching session, a group
 * that opens over the conversation being read, or a menu drawn half outside the window are all
 * failures of arithmetic rather than of markup.
 */

import { describe, expect, it } from "vitest";
import type { ProjectSessions, SessionSummary, WorkspaceInfo } from "../../web/src/api/types.ts";
import type { ProjectEntry } from "../../web/src/features/sidebar/tree/ProjectGroup.tsx";
import {
	filterEntries,
	isProjectExpanded,
	liveSessionMap,
	menuPlacement,
	sessionMenuPathOf,
	workspaceSuggestions,
} from "../../web/src/features/sidebar/tree/sidebar-selection.ts";

const session = (path: string, preview: string, name?: string): SessionSummary => ({
	path,
	id: path,
	cwd: "/work/a",
	...(name === undefined ? {} : { name }),
	preview,
	messageCount: 2,
	updatedAt: "2026-01-01T00:00:00.000Z",
});

const entry = (cwd: string, name: string, sessions: SessionSummary[]): ProjectEntry => ({
	cwd,
	name,
	exists: true,
	sessions,
	running: false,
	busy: false,
	live: 0,
});

const project = (cwd: string, name: string, sessions: SessionSummary[] = []): ProjectSessions => ({
	cwd,
	name,
	exists: true,
	sessions,
});

const workspace = (cwd: string, name: string, sessions: Array<{ path: string; busy: boolean }> = []): WorkspaceInfo => ({
	cwd,
	name,
	busy: sessions.some((live) => live.busy),
	running: sessions.length > 0,
	sessions: sessions.map((live) => ({
		path: live.path,
		busy: live.busy,
		sessionId: live.path,
		pid: 1,
		startedAt: 0,
	})),
});

describe("which sessions have a process of their own", () => {
	it("maps every live session to whether a turn is running behind it", () => {
		const map = liveSessionMap([
			workspace("/work/a", "a", [
				{ path: "/s/1.jsonl", busy: true },
				{ path: "/s/2.jsonl", busy: false },
			]),
			workspace("/work/b", "b", [{ path: "/s/3.jsonl", busy: true }]),
		]);

		// A row menu offers to stop a process only when it exists, and says if a turn is in it.
		expect([...map.entries()]).toEqual([
			["/s/1.jsonl", true],
			["/s/2.jsonl", false],
			["/s/3.jsonl", true],
		]);
	});

	it("maps nothing when no workspace is running", () => {
		expect(liveSessionMap([workspace("/work/a", "a")]).size).toBe(0);
	});
});

describe("which group shows a session's menu", () => {
	const group = entry("/work/a", "a", [session("/s/1.jsonl", "第一问"), session("/s/2.jsonl", "第二问")]);
	const other = entry("/work/b", "b", [session("/s/3.jsonl", "第三问")]);

	it("shows it on the group that owns the session", () => {
		expect(sessionMenuPathOf(group, "/s/2.jsonl")).toBe("/s/2.jsonl");
	});

	it("shows nothing on a group that does not own it", () => {
		// Two groups would otherwise both render the same open menu.
		expect(sessionMenuPathOf(other, "/s/2.jsonl")).toBeNull();
		expect(sessionMenuPathOf(group, null)).toBeNull();
	});
});

describe("the filter", () => {
	const alpha = entry("/work/alpha", "alpha", [
		session("/s/1.jsonl", "重构上传流程", "上传重构"),
		session("/s/2.jsonl", "修复登录跳转"),
	]);
	const beta = entry("/work/beta", "beta", [session("/s/3.jsonl", "写文档")]);

	it("keeps everything for an empty query", () => {
		expect(filterEntries([alpha, beta], "")).toEqual([alpha, beta]);
	});

	it("keeps a project by name, with all of its sessions", () => {
		const kept = filterEntries([alpha, beta], "alph");

		expect(kept.map((project) => project.cwd)).toEqual(["/work/alpha"]);
		expect(kept[0]?.sessions).toHaveLength(2);
	});

	it("keeps a project whose session matches, showing only the matching sessions", () => {
		const kept = filterEntries([alpha, beta], "登录");

		// The group survives because one of its rows does; the sibling row would be noise.
		expect(kept.map((project) => project.cwd)).toEqual(["/work/alpha"]);
		expect(kept[0]?.sessions.map((row) => row.path)).toEqual(["/s/2.jsonl"]);
	});

	it("matches the name a session was given, not only its first message", () => {
		expect(filterEntries([alpha], "上传重构")[0]?.sessions.map((row) => row.path)).toEqual(["/s/1.jsonl"]);
	});

	it("drops a project with nothing left in it", () => {
		expect(filterEntries([alpha, beta], "什么都没有")).toEqual([]);
	});
});

describe("whether a group is open", () => {
	const withSessions = entry("/work/a", "a", [session("/s/1.jsonl", "一")]);
	const empty = entry("/work/b", "b", []);

	it("is open by default when it holds the painted workspace", () => {
		expect(isProjectExpanded(withSessions, "/work/a", "", {})).toBe(true);
	});

	it("is open by default when it holds any session at all", () => {
		expect(isProjectExpanded(withSessions, "/work/other", "", {})).toBe(true);
	});

	it("is closed by default when it holds nothing and is not the one being read", () => {
		expect(isProjectExpanded(empty, "/work/other", "", {})).toBe(false);
	});

	it("takes the operator's word over the default", () => {
		expect(isProjectExpanded(withSessions, "/work/a", "", { "/work/a": true })).toBe(false);
		expect(isProjectExpanded(empty, "/work/other", "", { "/work/b": false })).toBe(true);
	});

	it("is open while a filter is on, because a match has to be reachable", () => {
		expect(isProjectExpanded(empty, "/work/other", "登录", { "/work/b": true })).toBe(true);
	});
});

describe("where a row menu lands", () => {
	/** The window the placement is clamped against; jsdom's is 1024×768. */
	const rect = (bottom: number, right: number): DOMRect =>
		({ top: bottom - 20, bottom, left: right - 20, right, width: 20, height: 20 }) as DOMRect;

	it("sits under the button, four pixels below it", () => {
		expect(menuPlacement(rect(300, 400))).toEqual({ top: 304, left: 244 });
	});

	it("flips up rather than run off the bottom", () => {
		const placed = menuPlacement(rect(window.innerHeight - 10, 400));

		// 768 - 140: the menu is about 140 tall, so its top is pinned to keep it on screen.
		expect(placed.top).toBe(628);
	});

	it("stays eight pixels inside the right edge", () => {
		const placed = menuPlacement(rect(300, window.innerWidth - 2));

		// 1024 - 172 is the rightmost a 156px menu may start at and keep an 8px margin.
		expect(placed.left).toBe(852);
	});

	it("never starts left of the window", () => {
		expect(menuPlacement(rect(300, 20)).left).toBe(8);
	});
});

describe("directories worth offering", () => {
	it("lists the ones with sessions that are not registered workspaces", () => {
		const suggestions = workspaceSuggestions(
			[project("/work/a", "a"), project("/work/b", "b")],
			[workspace("/work/a", "a", [{ path: "/s/1.jsonl", busy: false }])],
		);

		// `a` is already in the rail; offering it again would be a second row for one directory.
		expect(suggestions.map((candidate) => candidate.cwd)).toEqual(["/work/b"]);
	});

	it("offers nothing when every directory is already registered", () => {
		expect(workspaceSuggestions([project("/work/a", "a")], [workspace("/work/a", "a")])).toEqual([]);
	});
});
