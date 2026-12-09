/**
 * Session discovery: what the sidebar reads off disk, the summary cache that keeps a long
 * session list cheap, and the fence that keeps a rename or delete inside the session tree.
 */

import { appendFile, mkdir, mkdtemp, readFile, rm, symlink, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
	appendSessionName,
	deleteSessionFile,
	forkSessionFile,
	listProjects,
	readTranscript,
	transcriptPage,
} from "../../server/sessions/index.ts";

const PROJECT = "/tmp/litepi-project";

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
	agentDir = await mkdtemp(join(tmpdir(), "litepi-sessions-"));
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

		expect(project).toMatchObject({ cwd: PROJECT, name: "litepi-project", exists: false });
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

	it("cuts the preview at 160 characters and flattens the whitespace", async () => {
		// The sidebar has one line for the question, and a pasted log is one line with newlines
		// in it. The cut is a literal because the row's width is what it is cut for.
		const long = `line one\n\nline two   ${"x".repeat(200)}`;
		await writeSession("proj", "long.jsonl", header("long", PROJECT) + message("m1", "user", long));

		const [project] = await listProjects(agentDir);
		const preview = project?.sessions[0]?.preview ?? "";
		expect(preview).toHaveLength(161);
		expect(preview.endsWith("…")).toBe(true);
		expect(preview).not.toContain("\n");
		expect(preview.startsWith("line one line two xxx")).toBe(true);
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

describe("session file fence", () => {	it("appends a rename to a session file inside the tree", async () => {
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

	it("refuses a sibling directory whose name only starts with the session root's", async () => {
		// `/agent/sessions-evil/x.jsonl` shares the prefix `/agent/sessions`. A fence that compares
		// strings instead of path segments lets it through, and it is one rename away from writing
		// outside the tree while looking like it stayed inside.
		const sibling = join(agentDir, "sessions-evil");
		await mkdir(sibling, { recursive: true });
		const file = join(sibling, "s1.jsonl");
		await writeFile(file, header("s1", PROJECT) + message("m1", "user", "one"));

		await expect(appendSessionName(agentDir, file, "pwned")).rejects.toMatchObject({
			status: 403,
			message: expect.stringContaining("outside the session directory"),
		});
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

/**
 * The read-only side: what a session file alone can paint. A bridge that reads the file
 * must never need a pi process to show a conversation, and one bad line must not hide it.
 */

function messageEntry(role: string, text: string, at = "2026-01-01T00:00:01.000Z"): string {
	const millis = Date.parse(at);
	return `${JSON.stringify({
		type: "message",
		id: `m_${millis}_${role}`,
		timestamp: at,
		message: { role, content: text, timestamp: millis },
	})}\n`;
}

function entry(value: Record<string, unknown>, at = "2026-01-01T00:00:02.000Z"): string {
	return `${JSON.stringify({ id: "e", timestamp: at, ...value })}\n`;
}

describe("readTranscript", () => {
	it("reads the conversation, its name, model and thinking level off the file", async () => {
		const path = await writeSession(
			"proj",
			"s1.jsonl",
			header("s1", PROJECT) +
				messageEntry("user", "what changed?") +
				entry({ type: "model_change", provider: "anthropic", modelId: "claude-sonnet" }) +
				messageEntry("assistant", "the parser", "2026-01-01T00:00:03.000Z") +
				entry({ type: "thinking_level_change", thinkingLevel: "high" }) +
				info("i1", "  named session  "),
		);

		const transcript = await readTranscript(agentDir, path);

		expect(transcript).toMatchObject({
			id: "s1",
			cwd: PROJECT,
			name: "named session",
			model: { provider: "anthropic", id: "claude-sonnet" },
			thinkingLevel: "high",
			counts: { user: 1, assistant: 1, toolCalls: 0, toolResults: 0 },
		});
		expect(transcript?.messages).toHaveLength(2);
	});

	it("counts tool calls and results the way the stats do", async () => {
		const assistant = JSON.stringify({
			type: "message",
			id: "m2",
			timestamp: "2026-01-01T00:00:02.000Z",
			message: {
				role: "assistant",
				timestamp: Date.parse("2026-01-01T00:00:02.000Z"),
				content: [
					{ type: "text", text: "reading" },
					{ type: "toolCall", id: "t1", name: "read", arguments: { path: "a.ts" } },
				],
			},
		});
		const result = JSON.stringify({
			type: "message",
			id: "m3",
			timestamp: "2026-01-01T00:00:03.000Z",
			message: {
				role: "toolResult",
				toolCallId: "t1",
				toolName: "read",
				content: [{ type: "text", text: "one" }],
				timestamp: Date.parse("2026-01-01T00:00:03.000Z"),
			},
		});
		const path = await writeSession("proj", "s1.jsonl", `${header("s1", PROJECT)}${assistant}\n${result}\n`);

		const transcript = await readTranscript(agentDir, path);

		expect(transcript?.counts).toEqual({ user: 0, assistant: 1, toolCalls: 1, toolResults: 1 });
	});

	it("skips unknown entry types and a line that is not JSON", async () => {
		const path = await writeSession(
			"proj",
			"s1.jsonl",
			header("s1", PROJECT) +
				messageEntry("user", "one") +
				entry({ type: "label", targetId: "m1", label: "checkpoint" }) +
				"{not json\n" +
				messageEntry("assistant", "two", "2026-01-01T00:00:03.000Z"),
		);

		const transcript = await readTranscript(agentDir, path);
		expect(transcript?.messages.map((message) => message.role)).toEqual(["user", "assistant"]);
	});

	it("reads a compaction seam with the number of messages before it", async () => {
		const path = await writeSession(
			"proj",
			"s1.jsonl",
			header("s1", PROJECT) +
				messageEntry("user", "one") +
				entry({ type: "compaction", summary: "folded", tokensBefore: 1200 }),
		);

		const transcript = await readTranscript(agentDir, path);

		expect(transcript?.compactions).toEqual([
			{
				at: Date.parse("2026-01-01T00:00:02.000Z"),
				offset: 1,
				summary: "folded",
				boundary: 1,
				tokensBefore: 1200,
			},
		]);
	});

	it("reads nothing from a missing file, a foreign file or one outside the tree", async () => {
		const outside = join(agentDir, "bashrc");
		await writeFile(outside, messageEntry("user", "hi"));
		const foreign = await writeSession("proj", "foreign.jsonl", messageEntry("user", "hi"));

		expect(await readTranscript(agentDir, join(projectDir, "missing.jsonl"))).toBeNull();
		expect(await readTranscript(agentDir, outside)).toBeNull();
		expect(await readTranscript(agentDir, foreign)).toBeNull();
	});
});

describe("transcriptPage", () => {
	it("slices backwards without overlap and keeps each seam on one page", async () => {
		const path = await writeSession(
			"proj",
			"s1.jsonl",
			header("s1", PROJECT) +
				messageEntry("user", "m0", "2026-01-01T00:00:00.000Z") +
				messageEntry("user", "m1", "2026-01-01T00:00:01.000Z") +
				entry({ type: "compaction", summary: "middle" }) +
				messageEntry("user", "m2", "2026-01-01T00:00:02.000Z") +
				messageEntry("user", "m3", "2026-01-01T00:00:03.000Z") +
				messageEntry("user", "m4", "2026-01-01T00:00:04.000Z") +
				entry({ type: "compaction", summary: "tail" }),
		);
		const transcript = (await readTranscript(agentDir, path))!;

		const newest = transcriptPage(transcript, transcript.messages.length, 2);
		expect(newest).toMatchObject({ hasMore: true, oldestOffset: 3 });
		expect(newest.messages).toHaveLength(2);
		// A seam that folded the tail stays on the newest page; the middle one belongs below.
		expect(newest.compactions.map((seam) => seam.summary)).toEqual(["tail"]);

		const older = transcriptPage(transcript, newest.oldestOffset, 2);
		expect(older).toMatchObject({ hasMore: true, oldestOffset: 1 });
		expect(older.messages).toHaveLength(2);
		expect(older.compactions.map((seam) => seam.summary)).toEqual(["middle"]);

		const first = transcriptPage(transcript, older.oldestOffset, 2);
		expect(first).toMatchObject({ hasMore: false, oldestOffset: 0 });
		expect(first.messages).toHaveLength(1);
		expect(first.compactions).toEqual([]);
	});

	it("does not lend folds to a page that does not hold their messages", async () => {
		// The shape of a long session: six folds near the start, a short tail painted last.
		let file = header("s6", PROJECT);
		for (let index = 0; index < 12; index += 1) {
			file += messageEntry("user", `m${index}`, `2026-01-01T00:00:${String(index).padStart(2, "0")}.000Z`);
			if (index % 2 === 1) file += entry({ type: "compaction", summary: `fold${index}` });
		}
		const transcript = (await readTranscript(agentDir, await writeSession("proj", "s6.jsonl", file)))!;

		const newest = transcriptPage(transcript, transcript.messages.length, 2);
		// fold9 sits between the two messages above this page and its first one, so it comes
		// along and reads as the fold above the page; fold1 and fold3 folded what is not here.
		expect(newest.messages).toHaveLength(2);
		expect(newest.compactions.map((seam) => seam.summary)).toEqual(["fold9", "fold11"]);
		expect(newest.compactions.map((seam) => seam.summary)).not.toContain("fold1");

		const older = transcriptPage(transcript, newest.oldestOffset, 2);
		expect(older.compactions.map((seam) => seam.summary)).toEqual(["fold7"]);

		// Across the whole transcript every fold is handed out exactly once.
		const seen: string[] = [];
		let end = transcript.messages.length;
		while (end > 0) {
			const page = transcriptPage(transcript, end, 2);
			seen.push(...page.compactions.map((seam) => seam.summary));
			if (!page.hasMore) break;
			end = page.oldestOffset;
		}
		expect(seen.sort()).toEqual(["fold1", "fold11", "fold3", "fold5", "fold7", "fold9"]);
	});

	it("says how many user messages came before the page", async () => {
		// Three questions; a page holding the last two must know it starts at the second.
		let file = header("s7", PROJECT);
		for (let index = 0; index < 3; index += 1) {
			file += messageEntry("user", `m${index}`, `2026-01-01T00:00:0${index}.000Z`);
			file += messageEntry("assistant", `a${index}`, `2026-01-01T00:00:1${index}.000Z`);
		}
		const transcript = (await readTranscript(agentDir, await writeSession("proj", "s7.jsonl", file)))!;

		expect(transcriptPage(transcript, 6, 3).turnOffset).toBe(0);
		expect(transcriptPage(transcript, 6, 2).turnOffset).toBe(1);
		expect(transcriptPage(transcript, 6, 1).turnOffset).toBe(2);
	});

	it("clamps an offset past the end to the newest page", async () => {
		const path = await writeSession("proj", "s1.jsonl", header("s1", PROJECT) + messageEntry("user", "one"));
		const transcript = (await readTranscript(agentDir, path))!;

		expect(transcriptPage(transcript, 999, 30)).toMatchObject({ hasMore: false, oldestOffset: 0 });
		expect(transcriptPage(transcript, 999, 30).messages).toHaveLength(1);
	});
});

describe("forkSessionFile", () => {
	/** Two turns: the second one is what a fork drops. */
	async function twoTurns(): Promise<string> {
		return writeSession(
			"proj",
			"s1.jsonl",
			header("s1", PROJECT) +
				messageEntry("user", "first question") +
				messageEntry("assistant", "first answer", "2026-01-01T00:00:02.000Z") +
				messageEntry("user", "second question", "2026-01-01T00:00:03.000Z") +
				messageEntry("assistant", "second answer", "2026-01-01T00:00:04.000Z"),
		);
	}

	it("copies the conversation up to the dropped turn into a file of its own", async () => {
		const source = await twoTurns();
		const before = await readFile(source, "utf8");

		const forked = await forkSessionFile(agentDir, source, 1);
		expect(forked.kept).toBe(2);
		expect(forked.path).not.toBe(source);

		const lines = (await readFile(forked.path, "utf8")).trim().split("\n").map((line) => JSON.parse(line));
		expect(lines[0]).toMatchObject({ type: "session", cwd: PROJECT, parentSession: source, version: 3 });
		expect(lines[0].id).not.toBe("s1");
		expect(lines.slice(1).map((entry) => entry.message.content)).toEqual(["first question", "first answer"]);

		// The original is a record, not a working copy: a fork must not edit it.
		expect(await readFile(source, "utf8")).toBe(before);
	});

	it("keeps everything when no turn is dropped", async () => {
		const source = await twoTurns();
		const forked = await forkSessionFile(agentDir, source, 0);
		expect(forked.kept).toBe(4);
	});

	it("writes a header-only session when every turn is dropped", async () => {
		const source = await twoTurns();
		const forked = await forkSessionFile(agentDir, source, 5);
		expect(forked.kept).toBe(0);
		const lines = (await readFile(forked.path, "utf8")).trim().split("\n");
		expect(lines).toHaveLength(1);
	});

	it("carries the entries between turns, so a model change is not lost", async () => {
		const source = await writeSession(
			"proj",
			"s1.jsonl",
			header("s1", PROJECT) +
				messageEntry("user", "first") +
				entry({ type: "model_change", provider: "anthropic", modelId: "claude-sonnet" }) +
				messageEntry("assistant", "answer", "2026-01-01T00:00:02.000Z") +
				messageEntry("user", "second", "2026-01-01T00:00:03.000Z"),
		);
		const forked = await forkSessionFile(agentDir, source, 1);
		const forkedTranscript = (await readTranscript(agentDir, forked.path))!;
		expect(forkedTranscript.model).toEqual({ provider: "anthropic", id: "claude-sonnet" });
		expect(forkedTranscript.messages).toHaveLength(2);
	});

	it("refuses to fork a file outside the session tree", async () => {
		const outside = join(agentDir, "outside.jsonl");
		await writeFile(outside, header("x", PROJECT));
		await expect(forkSessionFile(agentDir, outside, 0)).rejects.toThrow(/outside the session/);
	});
});
