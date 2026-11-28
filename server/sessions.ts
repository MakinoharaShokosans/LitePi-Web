/**
 * Session discovery for the bridge.
 *
 * Depends only on the on-disk session format pi documents (one JSONL header line
 * plus append-only entries), so the bridge never imports coding-agent internals.
 */

import { createReadStream } from "node:fs";
import { access, appendFile, readdir, realpath, stat, unlink } from "node:fs/promises";
import { basename, join, resolve, sep } from "node:path";
import { createInterface } from "node:readline";
import type { ProjectSessions, SessionSummary } from "../shared/types.ts";
import { HttpError } from "./http-error.ts";

interface SessionHeader {
	type: "session";
	id?: string;
	timestamp?: string;
	cwd?: string;
}

interface SessionEntryLine {
	type?: string;
	id?: string;
	timestamp?: string;
	name?: string;
	message?: { role?: string; content?: unknown };
}

const PREVIEW_LIMIT = 160;

/** What the sidebar needs from one session file, kept apart from its path. */
interface SessionScan {
	/** False when the first line is not a session header, so the file is not a session. */
	session: boolean;
	id: string;
	cwd: string;
	name?: string;
	preview: string;
	messageCount: number;
	updatedAt: string;
}

interface CachedScan {
	size: number;
	mtimeMs: number;
	scan: SessionScan;
}

/**
 * Scans keyed by file, reused while the file's size and mtime are unchanged.
 *
 * Without this, every bootstrap and every finished turn re-reads every session file
 * on disk, which turns a long session list into tens of megabytes per event.
 */
const scans = new Map<string, CachedScan>();

function textFromContent(content: unknown): string {
	if (typeof content === "string") return content;
	if (!Array.isArray(content)) return "";
	for (const block of content) {
		if (typeof block !== "object" || block === null) continue;
		const candidate = block as { type?: unknown; text?: unknown };
		if (candidate.type === "text" && typeof candidate.text === "string") return candidate.text;
	}
	return "";
}

function previewOf(text: string): string {
	const flat = text.replace(/\s+/g, " ").trim();
	return flat.length > PREVIEW_LIMIT ? `${flat.slice(0, PREVIEW_LIMIT)}…` : flat;
}

/**
 * Reads one session file, keeping only the fields the sidebar needs.
 *
 * A file that has not changed since the last listing is not read again: the cache is
 * keyed on size and mtime, which is what an append-only session file changes.
 */
async function scanSession(path: string): Promise<SessionScan | null> {
	const info = await stat(path).catch(() => null);
	if (info === null) {
		scans.delete(path);
		return null;
	}

	const cached = scans.get(path);
	if (cached !== undefined && cached.size === info.size && cached.mtimeMs === info.mtimeMs) {
		return cached.scan.session ? cached.scan : null;
	}

	const scan = await parseSession(path, info.mtime.toISOString());
	scans.set(path, { size: info.size, mtimeMs: info.mtimeMs, scan });
	return scan.session ? scan : null;
}

/** Reads a session file from the first line; a file that does not start with a header is not one. */
async function parseSession(path: string, fallbackTime: string): Promise<SessionScan> {
	const lines = createInterface({ input: createReadStream(path, "utf8"), crlfDelay: Infinity });

	let header: SessionHeader | undefined;
	let name: string | undefined;
	let preview = "";
	let messageCount = 0;
	let updatedAt = fallbackTime;

	try {
		for await (const line of lines) {
			if (line.trim().length === 0) continue;
			let entry: SessionEntryLine;
			try {
				entry = JSON.parse(line) as SessionEntryLine;
			} catch {
				continue;
			}

			if (header === undefined) {
				if (entry.type !== "session") break;
				header = entry as SessionHeader;
				if (typeof header.timestamp === "string") updatedAt = header.timestamp;
				continue;
			}

			if (typeof entry.timestamp === "string") updatedAt = entry.timestamp;
			if (entry.type === "session_info") {
				name = entry.name?.trim() || undefined;
				continue;
			}
			if (entry.type !== "message") continue;
			messageCount += 1;
			if (preview.length === 0 && entry.message?.role === "user") {
				preview = previewOf(textFromContent(entry.message.content));
			}
		}
	} finally {
		lines.close();
	}

	if (header === undefined) {
		return { session: false, id: "", cwd: "", preview: "", messageCount: 0, updatedAt };
	}
	return {
		session: true,
		id: header.id ?? basename(path, ".jsonl"),
		cwd: header.cwd ?? "",
		...(name !== undefined ? { name } : {}),
		preview,
		messageCount,
		updatedAt,
	};
}

/** Reads the id of the last entry so a rename keeps the tree intact. */
async function lastEntryId(path: string): Promise<string | null> {
	const lines = createInterface({ input: createReadStream(path, "utf8"), crlfDelay: Infinity });
	let lastId: string | null = null;
	try {
		for await (const line of lines) {
			if (line.trim().length === 0) continue;
			try {
				const entry = JSON.parse(line) as SessionEntryLine;
				if (entry.type !== "session" && typeof entry.id === "string") lastId = entry.id;
			} catch {
				// Skip unreadable lines; the rename entry tolerates a null parent.
			}
		}
	} finally {
		lines.close();
	}
	return lastId;
}

function projectName(cwd: string): string {
	return basename(cwd) || cwd;
}

/** Lists every project that has stored sessions, newest session first. */
export async function listProjects(agentDir: string): Promise<ProjectSessions[]> {
	const root = join(agentDir, "sessions");
	const dirents = await readdir(root, { withFileTypes: true }).catch(() => []);
	const projects: ProjectSessions[] = [];
	// Every file this pass looked at; scans for files that are gone are dropped afterwards
	// so a deleted session does not stay in memory for the bridge's lifetime.
	const seen = new Set<string>();

	for (const dirent of dirents) {
		if (!dirent.isDirectory()) continue;
		const dir = join(root, dirent.name);
		const files = (await readdir(dir).catch(() => [])).filter((file) => file.endsWith(".jsonl"));
		const summaries: SessionSummary[] = [];
		for (const file of files) {
			const path = join(dir, file);
			seen.add(path);
			const scan = await scanSession(path);
			if (scan === null || scan.cwd.length === 0) continue;
			summaries.push({
				path,
				id: scan.id,
				cwd: scan.cwd,
				...(scan.name !== undefined ? { name: scan.name } : {}),
				preview: scan.preview,
				messageCount: scan.messageCount,
				updatedAt: scan.updatedAt,
			});
		}
		if (summaries.length === 0) continue;

		summaries.sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
		const cwd = summaries[0]?.cwd ?? dirent.name;
		const exists = await access(cwd).then(
			() => true,
			() => false,
		);
		projects.push({ cwd, name: projectName(cwd), exists, sessions: summaries });
	}

	for (const cachedPath of [...scans.keys()]) {
		if (!seen.has(cachedPath)) scans.delete(cachedPath);
	}

	projects.sort((left, right) =>
		(right.sessions[0]?.updatedAt ?? "").localeCompare(left.sessions[0]?.updatedAt ?? ""),
	);
	return projects;
}

/**
 * The newest stored session of `cwd`, or undefined when the directory has none.
 *
 * Opening a workspace resumes this one, so a restart of the bridge never turns into a
 * silent new conversation.
 */
export async function latestSession(agentDir: string, cwd: string): Promise<string | undefined> {
	const projects = await listProjects(agentDir);
	return projects.find((project) => project.cwd === cwd)?.sessions[0]?.path;
}

/**
 * The path a write may touch: a `.jsonl` file inside the agent's session tree.
 *
 * The path comes from the browser, so it is refused rather than trusted: `realpath`
 * makes a symlink inside the tree resolve to its target and fail the confinement
 * check when that target is somewhere else.
 */
async function sessionFileIn(agentDir: string, path: string): Promise<string> {
	const root = await realpath(resolve(agentDir, "sessions"));
	const file = await realpath(resolve(path));
	if (!file.startsWith(`${root}${sep}`) || !file.endsWith(".jsonl")) {
		throw HttpError.refused("refusing to touch a file outside the session directory");
	}
	return file;
}

/** Appends a `session_info` entry, which is how pi itself renames a session file. */
export async function appendSessionName(agentDir: string, path: string, name: string): Promise<void> {
	const file = await sessionFileIn(agentDir, path);
	const sanitized = name.replace(/[\r\n]+/g, " ").trim();
	const entry = {
		type: "session_info",
		id: `web_rename_${Date.now().toString(36)}`,
		parentId: await lastEntryId(file),
		timestamp: new Date().toISOString(),
		name: sanitized,
	};
	await appendFile(file, `${JSON.stringify(entry)}\n`, "utf8");
}

/** Deletes a session file, refusing paths outside the agent's session tree. */
export async function deleteSessionFile(agentDir: string, path: string): Promise<void> {
	await unlink(await sessionFileIn(agentDir, path));
}
