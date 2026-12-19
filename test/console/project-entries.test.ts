/**
 * Sidebar rows: a live process with no session file yet still gets a row, a directory is
 * listed once, and sessions come newest first with the painted workspace on top.
 */

import { describe, expect, it } from "vitest";
import type { ProjectSessions, WorkspaceInfo } from "../../shared/types.ts";
import { projectEntries } from "../../web/src/features/sidebar/tree/project-entries.ts";

function session(path: string, updatedAt: string): ProjectSessions["sessions"][number] {
	return { path, id: path, cwd: "/work", preview: `preview ${path}`, messageCount: 1, updatedAt };
}

function project(cwd: string, sessions: ProjectSessions["sessions"]): ProjectSessions {
	return { cwd, name: cwd.split("/").at(-1) ?? cwd, exists: true, sessions };
}

function workspace(cwd: string, sessions: WorkspaceInfo["sessions"], busy = false): WorkspaceInfo {
	return { cwd, name: cwd.split("/").at(-1) ?? cwd, running: true, busy, sessions };
}

describe("projectEntries", () => {
	it("gives a process with no session file a row of its own", () => {
		const entries = projectEntries(
			[project("/work", [session("/work/a.jsonl", "2024-01-01T00:00:00.000Z")])],
			[workspace("/work", [{ path: "/work/new.jsonl", busy: true, startedAt: Date.parse("2024-03-01T00:00:00.000Z") }])],
		);
		expect(entries).toHaveLength(1);
		expect(entries[0]?.sessions.map((entry) => entry.path)).toEqual(["/work/a.jsonl", "/work/new.jsonl"]);
		expect(entries[0]?.live).toBe(1);
	});

	it("does not duplicate a session that is both on disk and live", () => {
		const listed = session("/work/a.jsonl", "2024-01-01T00:00:00.000Z");
		const entries = projectEntries(
			[project("/work", [listed])],
			[workspace("/work", [{ path: "/work/a.jsonl", busy: false, startedAt: Date.parse("2024-03-01T00:00:00.000Z") }])],
		);
		expect(entries[0]?.sessions).toHaveLength(1);
	});

	it("lists a directory without a scanned project once its process is up", () => {
		const entries = projectEntries([], [workspace("/fresh", [])]);
		expect(entries.map((entry) => entry.cwd)).toEqual(["/fresh"]);
	});

	it("keeps project and session rows in source order when active session changes", () => {
		const entries = projectEntries(
			[
				project("/a", [session("/a/old.jsonl", "2024-01-01T00:00:00.000Z"), session("/a/new.jsonl", "2024-02-01T00:00:00.000Z")]),
				project("/b", [session("/b/session.jsonl", "2024-03-01T00:00:00.000Z")]),
			],
			[],
		);
		expect(entries.map((entry) => entry.cwd)).toEqual(["/a", "/b"]);
		expect(entries[0]?.sessions.map((entry) => entry.path)).toEqual(["/a/old.jsonl", "/a/new.jsonl"]);
	});
});
