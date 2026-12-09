/**
 * @vitest-environment jsdom
 *
 * What the browser remembers between paints: the session each workspace was last at, and the
 * prompts still waiting for a turn to end.
 *
 * Both live in localStorage under hand-editable keys, so the questions are the hostile ones:
 * what happens when the value is not what this code wrote, when the quota is full, when the
 * remembered session no longer exists, and when private mode makes storage throw.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ProjectSessions, WorkspaceInfo } from "../../web/src/api/types.ts";
import {
	lastSessionOf,
	newQueueItem,
	readLocalQueue,
	writeLastSession,
	writeLocalQueue,
} from "../../web/src/state/model/queue.ts";

const LAST_SESSION_KEY = "litepi:last-session";
const QUEUE_PREFIX = "litepi:queue:";

/** A project listing the named session files, and nothing else that these rules read. */
function project(paths: string[]): ProjectSessions {
	return {
		cwd: "/work",
		name: "work",
		exists: true,
		sessions: paths.map((path) => ({
			path,
			id: path,
			cwd: "/work",
			preview: "",
			messageCount: 0,
			updatedAt: "",
		})),
	};
}

/** A running workspace holding the named sessions. */
function workspace(paths: string[]): WorkspaceInfo {
	return {
		cwd: "/work",
		name: "work",
		busy: false,
		running: true,
		sessions: paths.map((path) => ({ path, busy: false, startedAt: 0 })),
	};
}

beforeEach(() => {
	localStorage.clear();
});

afterEach(() => {
	vi.restoreAllMocks();
});

describe("the session a workspace was last at", () => {
	it("is remembered per workspace", () => {
		writeLastSession("/work", "/work/a.jsonl");
		writeLastSession("/other", "/other/b.jsonl");

		expect(JSON.parse(localStorage.getItem(LAST_SESSION_KEY) ?? "{}")).toEqual({
			"/work": "/work/a.jsonl",
			"/other": "/other/b.jsonl",
		});
	});

	it("does not rewrite the same value", () => {
		writeLastSession("/work", "/work/a.jsonl");
		const setItem = vi.spyOn(Storage.prototype, "setItem");

		writeLastSession("/work", "/work/a.jsonl");

		// This runs on every paint; a write per frame would be a write per token.
		expect(setItem).not.toHaveBeenCalled();
	});

	it("is only offered back while it still exists", () => {
		writeLastSession("/work", "/work/a.jsonl");

		expect(lastSessionOf("/work", [project(["/work/a.jsonl"])], [])).toBe("/work/a.jsonl");
		// A path nobody lists any more would make pi adopt it as a brand-new empty session.
		expect(lastSessionOf("/work", [project(["/work/b.jsonl"])], [])).toBeNull();
	});

	it("is found in the workspace list too, not only in the projects", () => {
		writeLastSession("/work", "/work/a.jsonl");

		expect(lastSessionOf("/work", [], [workspace(["/work/a.jsonl"])])).toBe("/work/a.jsonl");
	});

	it("is nothing at all for a workspace it never saw", () => {
		expect(lastSessionOf("/never", [], [])).toBeNull();
	});

	it("survives a value this code did not write", () => {
		localStorage.setItem(LAST_SESSION_KEY, "[1,2,3]");

		// An array is not a map of workspaces, and guessing at it would put a wrong path in pi.
		expect(lastSessionOf("/work", [project(["/work/a.jsonl"])], [])).toBeNull();
		writeLastSession("/work", "/work/a.jsonl");
		expect(lastSessionOf("/work", [project(["/work/a.jsonl"])], [])).toBe("/work/a.jsonl");
	});

	it("survives storage that refuses to write", () => {
		vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
			throw new Error("QuotaExceededError");
		});

		// A full quota is not worth failing a paint over.
		expect(() => writeLastSession("/work", "/work/a.jsonl")).not.toThrow();
	});

	it("survives storage that refuses to be read", () => {
		vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
			throw new Error("SecurityError");
		});

		// Private mode throws on read as well as on write.
		expect(lastSessionOf("/work", [project(["/work/a.jsonl"])], [])).toBeNull();
		expect(readLocalQueue("/work/a.jsonl")).toEqual([]);
	});
});

describe("the queue of prompts", () => {
	it("is written per session and removed when it empties", () => {
		const item = newQueueItem("接着做", "followUp");
		writeLocalQueue("/work/a.jsonl", [item]);

		expect(readLocalQueue("/work/a.jsonl")).toEqual([item]);
		expect(localStorage.getItem(`${QUEUE_PREFIX}/work/a.jsonl`)).not.toBeNull();

		writeLocalQueue("/work/a.jsonl", []);

		// An empty list is the absence of a key, not a key holding `[]`.
		expect(localStorage.getItem(`${QUEUE_PREFIX}/work/a.jsonl`)).toBeNull();
		expect(readLocalQueue("/work/a.jsonl")).toEqual([]);
	});

	it("keeps two sessions apart", () => {
		writeLocalQueue("/a.jsonl", [newQueueItem("一", "followUp")]);
		writeLocalQueue("/b.jsonl", [newQueueItem("二", "steer")]);

		expect(readLocalQueue("/a.jsonl").map((item) => item.text)).toEqual(["一"]);
		expect(readLocalQueue("/b.jsonl").map((item) => item.text)).toEqual(["二"]);
	});

	it("writes nothing for a session that has no file", () => {
		writeLocalQueue(null, [newQueueItem("孤零零", "followUp")]);

		expect(Object.keys(localStorage)).toEqual([]);
		expect(readLocalQueue(null)).toEqual([]);
	});

	it("drops rows that are not queue items", () => {
		const good = newQueueItem("留着", "followUp");
		localStorage.setItem(
			`${QUEUE_PREFIX}/a.jsonl`,
			JSON.stringify([good, { id: 1 }, { id: "x", text: "y", mode: "later", at: 0 }, null, "text"]),
		);

		// A hand-edited value must not put a malformed row in front of a real prompt.
		expect(readLocalQueue("/a.jsonl")).toEqual([good]);
	});

	it("reads a value that is not a list as an empty queue", () => {
		localStorage.setItem(`${QUEUE_PREFIX}/a.jsonl`, "{\"id\":\"x\"}");

		expect(readLocalQueue("/a.jsonl")).toEqual([]);
	});

	it("survives storage that refuses to write", () => {
		vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
			throw new Error("QuotaExceededError");
		});

		expect(() => writeLocalQueue("/a.jsonl", [newQueueItem("t", "steer")])).not.toThrow();
	});
});

describe("a new queue row", () => {
	it("carries its text, its mode and when it was typed", () => {
		const before = Date.now();
		const item = newQueueItem(" 写测试 ", "steer");

		expect(item.text).toBe(" 写测试 ");
		expect(item.mode).toBe("steer");
		expect(item.at).toBeGreaterThanOrEqual(before);
	});

	it("gives two rows different ids", () => {
		expect(newQueueItem("a", "steer").id).not.toBe(newQueueItem("a", "steer").id);
	});
});
