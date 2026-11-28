/**
 * Session discovery: what the sidebar reads off disk, the summary cache that keeps a long
 * session list cheap, and the fence that keeps a rename or delete inside the session tree.
 */

import { appendFile, mkdir, mkdtemp, readFile, rm, symlink, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { appendSessionName, deleteSessionFile, listProjects } from "../server/sessions.ts";

const PROJECT = "/tmp/pi-web-project";

function header(id: string, cwd: string, at = "2026-01-01T00:00:00.000Z"): string {
	return `${JSON.stringify({ type: "session", id, timestamp: at, cwd })}\n`;
}

function message(id: string, role: string, text: string, at = "2026-01-01T00:00:01.000Z"): string {
	return `${JSON.stringify({ type: "message", id, timestamp: at, message: { role, content: text } })}\n`;
}

function info(id: string, name: string, at = "2026-01-01T00:00:02.000Z"): string {
	return `${JSON.stringify({ type: "session_info", id, timestamp: at, name })}\n`;
}

let agentDir: string;
let sessionsDir: string;
let projectDir: string;

/** Writes one session file and returns its path. */
async function writeSession(project: string, name: string, body: string): Promise<string> {
	const dir = join(sessionsDir, project);
	await mkdir(dir, { recursive: true });
	const path = join(dir, name);
	await writeFile(path, body);
	return path;
}

beforeEach(async () => {
	agentDir = await mkdtemp(join(tmpdir(), "pi-web-sessions-"));
	sessionsDir = join(agentDir, "sessions");
	projectDir = join(sessionsDir, "proj");
	await mkdir(projectDir, { recursive: true });
});

afterEach(async () => {
	await rm(agentDir, { recursive: true, force: true });
});

describe("listProjects", () => {
	it("reports the fields the sidebar shows", async () => {
		const path = await writeSession(
			"proj",
			"s1.jsonl",
			header("s1", PROJECT) +
				message("m1", "user", "  first   the\nquestion  ") +
				message("m2", "assistant", "answer") +
				info("i1", "  named session  "),
		);
		const [project] = await listProjects(agentDir);

		expect(project).toMatchObject({ cwd: PROJECT, name: "pi-web-project", exists: false });
		expect(project?.sessions).toHaveLength(1);
		expect(project?.sessions[0]).toMatchObject({
			path,
			id: "s1",
			preview: "first the question",
			name: "named session",
			messageCount: 2,
			updatedAt: "2026-01-01T00:00:02.000Z",
		});
	});

	it("skips a jsonl file that does not start with a session header", async () => {
		await writeSession("proj", "foreign.jsonl", message("m1", "user", "hi"));
		expect(await listProjects(agentDir)).toEqual([]);
	});

	it("sorts sessions newest first and projects by their newest session", async () => {
		await writeSession("a", "old.jsonl", header("old", PROJECT, "2026-01-01T00:00:00.000Z"));
		await writeSession("a", "new.jsonl", header("new", PROJECT, "2026-05-01T00:00:00.000Z"));
		await writeSession("b", "mid.jsonl", header("mid", PROJECT, "2026-03-01T00:00:00.000Z"));

		const projects = await listProjects(agentDir);
		expect(projects.map((project) => project.sessions[0]?.id)).toEqual(["new", "mid"]);
		expect(projects[0]?.sessions.map((session) => session.id)).toEqual(["new", "old"]);
	});
});

describe("listProjects summary cache", () => {
	it("returns the same result whether or not the file was read before", async () => {
		await writeSession("proj", "s1.jsonl", header("s1", PROJECT) + message("m1", "user", "one"));
		const cold = await listProjects(agentDir);
		const warm = await listProjects(agentDir);
		expect(warm).toEqual(cold);
	});

	it("re-reads a file that grew, so a finished turn shows up", async () => {
		const path = await writeSession("proj", "s1.jsonl", header("s1", PROJECT) + message("m1", "user", "one"));
		expect((await listProjects(agentDir))[0]?.sessions[0]?.messageCount).toBe(1);

		await appendFile(path, message("m2", "assistant", "two", "2026-02-01T00:00:00.000Z"));
		const grown = (await listProjects(agentDir))[0]?.sessions[0];
		expect(grown).toMatchObject({ messageCount: 2, updatedAt: "2026-02-01T00:00:00.000Z" });
	});

	it("re-reads a file that gained a rename", async () => {
		const path = await writeSession("proj", "s1.jsonl", header("s1", PROJECT) + message("m1", "user", "one"));
		expect((await listProjects(agentDir))[0]?.sessions[0]?.name).toBeUndefined();

		await appendFile(path, info("i1", "renamed"));
		expect((await listProjects(agentDir))[0]?.sessions[0]?.name).toBe("renamed");
	});

	it("re-reads a file rewritten in place", async () => {
		const path = await writeSession("proj", "s1.jsonl", header("s1", PROJECT) + message("m1", "user", "one"));
		await listProjects(agentDir);

		await writeFile(
			path,
			header("s1", PROJECT, "2026-06-01T00:00:00.000Z") +
				message("only", "user", "rewritten", "2026-06-02T00:00:00.000Z"),
		);
		const session = (await listProjects(agentDir))[0]?.sessions[0];
		expect(session).toMatchObject({ preview: "rewritten", messageCount: 1, updatedAt: "2026-06-02T00:00:00.000Z" });
	});

	it("drops a deleted session and stays stable afterwards", async () => {
		const path = await writeSession("proj", "s1.jsonl", header("s1", PROJECT) + message("m1", "user", "one"));
		await writeSession("proj", "s2.jsonl", header("s2", PROJECT));
		await listProjects(agentDir);

		await unlink(path);
		expect(await listProjects(agentDir)).toMatchObject([{ sessions: [{ id: "s2" }] }]);
		expect(await listProjects(agentDir)).toMatchObject([{ sessions: [{ id: "s2" }] }]);
	});
});

describe("session file fence", () => {
	it("appends a rename to a session file inside the tree", async () => {
		const path = await writeSession("proj", "s1.jsonl", header("s1", PROJECT) + message("m1", "user", "one"));
		await appendSessionName(agentDir, path, "renamed");

		const [project] = await listProjects(agentDir);
		expect(project?.sessions[0]?.name).toBe("renamed");
	});

	it("refuses to rename a file outside the session tree", async () => {
		const outside = join(agentDir, "bashrc");
		await writeFile(outside, "precious\n");
		await expect(appendSessionName(agentDir, outside, "pwned")).rejects.toMatchObject({
			status: 403,
			message: expect.stringContaining("outside the session directory"),
		});
		expect(await readFile(outside, "utf8")).toBe("precious\n");
	});

	it("refuses a symlink that points outside the tree", async () => {
		const outside = join(agentDir, "bashrc");
		await writeFile(outside, "precious\n");
		const link = join(projectDir, "link.jsonl");
		await symlink(outside, link);

		await expect(appendSessionName(agentDir, link, "pwned")).rejects.toMatchObject({ status: 403 });
	});

	it("deletes a session file inside the tree", async () => {
		const path = await writeSession("proj", "s1.jsonl", header("s1", PROJECT));
		await deleteSessionFile(agentDir, path);
		expect(await listProjects(agentDir)).toEqual([]);
	});

	it("refuses to delete outside the tree", async () => {
		const outside = join(agentDir, "bashrc");
		await writeFile(outside, "precious\n");
		await expect(deleteSessionFile(agentDir, outside)).rejects.toMatchObject({ status: 403 });
	});

	it("refuses a non-jsonl file inside the tree", async () => {
		const path = join(projectDir, "notes.txt");
		await writeFile(path, "hi");
		await expect(deleteSessionFile(agentDir, path)).rejects.toMatchObject({ status: 403 });
	});
});
