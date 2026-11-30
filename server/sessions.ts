/**
 * Session discovery for the bridge.
 *
 * Depends only on the on-disk session format pi documents (one JSONL header line
 * plus append-only entries), so the bridge never imports coding-agent internals.
 */

import { randomBytes } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { access, appendFile, readdir, realpath, stat, unlink } from "node:fs/promises";
import { basename, dirname, join, resolve, sep } from "node:path";
import { createInterface } from "node:readline";
import { finished } from "node:stream/promises";
import type { CompactionRecord, MessagePage, PiMessage, ProjectSessions, SessionSummary, ThinkingLevel } from "../shared/types.ts";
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

/** Every kind of line a read-only transcript understands; anything else is skipped. */
interface TranscriptEntryLine {
	type?: string;
	/** On the header line only: the format version and, for a fork, the file it came from. */
	version?: number;
	parentSession?: string;
	cwd?: string;
	id?: string;
	timestamp?: string;
	name?: string;
	message?: unknown;
	provider?: string;
	modelId?: string;
	model?: string;
	thinkingLevel?: string;
	level?: string;
	summary?: string;
	tokensBefore?: number;
}

/** A compaction seam plus where it sits: the number of message entries before it. */
export interface TranscriptCompaction extends CompactionRecord {
	boundary: number;
}

/** What the console can paint from a session file, with no pi process behind it. */
export interface SessionTranscript {
	id: string;
	cwd: string;
	name?: string;
	model?: { provider: string; id: string };
	thinkingLevel?: ThinkingLevel;
	/** Every message entry of the file, oldest first. */
	messages: PiMessage[];
	compactions: TranscriptCompaction[];
	/** What a stopped session's stats can still say: how many messages of each kind. */
	counts: { user: number; assistant: number; toolCalls: number; toolResults: number };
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

const MESSAGE_ROLES = new Set(["user", "assistant", "toolResult", "bashExecution"]);
const THINKING_LEVELS: readonly string[] = ["off", "minimal", "low", "medium", "high", "xhigh", "max"];

function thinkingLevelOf(value: unknown): ThinkingLevel | undefined {
	return typeof value === "string" && THINKING_LEVELS.includes(value) ? (value as ThinkingLevel) : undefined;
}

/**
 * One `message` entry of a session file, or null when the line is not a message.
 *
 * A message without a role or a timestamp cannot be placed in a turn, so it is dropped
 * like an unreadable line instead of reaching the transcript and breaking the paint.
 */
function messageOf(value: unknown): PiMessage | null {
	if (typeof value !== "object" || value === null) return null;
	const candidate = value as { role?: unknown; timestamp?: unknown };
	if (typeof candidate.role !== "string" || !MESSAGE_ROLES.has(candidate.role)) return null;
	if (typeof candidate.timestamp !== "number") return null;
	return value as PiMessage;
}

/** A `compaction` entry, stamped with how many messages came before the seam. */
function compactionOf(entry: TranscriptEntryLine, boundary: number): TranscriptCompaction | null {
	if (typeof entry.summary !== "string") return null;
	const at = entry.timestamp === undefined ? Number.NaN : Date.parse(entry.timestamp);
	if (Number.isNaN(at)) return null;
	return {
		at,
		summary: entry.summary,
		boundary,
		...(typeof entry.tokensBefore === "number" ? { tokensBefore: entry.tokensBefore } : {}),
	};
}

/** The provider and model a `model_change` entry switched to. */
function modelOf(entry: TranscriptEntryLine): { provider: string; id: string } | undefined {
	const id = typeof entry.modelId === "string" ? entry.modelId : entry.model;
	if (typeof entry.provider !== "string" || entry.provider.length === 0) return undefined;
	return typeof id === "string" && id.length > 0 ? { provider: entry.provider, id } : undefined;
}

/** Tool calls an assistant message carries, which the session stats count. */
function toolCallsOf(message: PiMessage): number {
	if (message.role !== "assistant" || !Array.isArray(message.content)) return 0;
	return message.content.filter((block) => block.type === "toolCall").length;
}

/**
 * Reads one session file into the transcript the console paints.
 *
 * Only `message`, `compaction`, `session_info`, `model_change` and `thinking_level_change`
 * entries are read; anything else (labels, custom entries, a format this bridge does not
 * know) is skipped, and a line that is not JSON is skipped rather than failing the read,
 * because one bad line must not hide the rest of the conversation.
 */
async function parseTranscript(path: string): Promise<SessionTranscript | null> {
	const lines = createInterface({ input: createReadStream(path, "utf8"), crlfDelay: Infinity });

	let header: SessionHeader | undefined;
	let name: string | undefined;
	let model: { provider: string; id: string } | undefined;
	let thinkingLevel: ThinkingLevel | undefined;
	const messages: PiMessage[] = [];
	const compactions: TranscriptCompaction[] = [];
	let user = 0;
	let assistant = 0;
	let toolCalls = 0;
	let toolResults = 0;

	try {
		for await (const line of lines) {
			if (line.trim().length === 0) continue;
			let entry: TranscriptEntryLine;
			try {
				entry = JSON.parse(line) as TranscriptEntryLine;
			} catch {
				continue;
			}

			if (header === undefined) {
				if (entry.type !== "session") return null;
				header = entry as SessionHeader;
				continue;
			}

			switch (entry.type) {
				case "message": {
					const message = messageOf(entry.message);
					if (message === null) break;
					messages.push(message);
					if (message.role === "user") user += 1;
					else if (message.role === "assistant") {
						assistant += 1;
						toolCalls += toolCallsOf(message);
					} else if (message.role === "toolResult") toolResults += 1;
					break;
				}
				case "compaction": {
					const seam = compactionOf(entry, messages.length);
					if (seam !== null) compactions.push(seam);
					break;
				}
				case "session_info":
					if (typeof entry.name === "string" && entry.name.trim().length > 0) name = entry.name.trim();
					break;
				case "model_change":
					model = modelOf(entry) ?? model;
					break;
				case "thinking_level_change":
					thinkingLevel = thinkingLevelOf(entry.thinkingLevel ?? entry.level) ?? thinkingLevel;
					break;
				default:
					break;
			}
		}
	} finally {
		lines.close();
	}

	if (header === undefined) return null;
	return {
		id: header.id ?? basename(path, ".jsonl"),
		cwd: header.cwd ?? "",
		...(name !== undefined ? { name } : {}),
		...(model !== undefined ? { model } : {}),
		...(thinkingLevel !== undefined ? { thinkingLevel } : {}),
		messages,
		compactions,
		counts: { user, assistant, toolCalls, toolResults },
	};
}

/**
 * The transcript of one session file, or null when there is nothing this bridge may read:
 * a path outside `<agentDir>/sessions`, a missing file (a session before its first
 * message), or a file that does not start with a session header.
 */
export async function readTranscript(agentDir: string, path: string): Promise<SessionTranscript | null> {
	const file = await sessionFileIn(agentDir, path).catch(() => null);
	if (file === null) return null;
	return parseTranscript(file);
}

/** A compaction seam as the console receives it; its position stays behind. */
function compactionRecordOf(seam: TranscriptCompaction): CompactionRecord {
	return {
		at: seam.at,
		summary: seam.summary,
		...(seam.tokensBefore !== undefined ? { tokensBefore: seam.tokensBefore } : {}),
	};
}

/**
 * One page of a transcript, ending just before `end` and `limit` messages long.
 *
 * Offsets are indices into the file's message entries, so a page fetched with
 * `before: oldestOffset` continues exactly where the painted one began.
 *
 * `turnOffset` says how many user messages came before the page, so the console can number a
 * turn `#26` rather than `#1` just because the page starts there.
 *
 * A compaction belongs to the page that holds the message following it, and to that page
 * only: `boundary` is that message's index, so the seam rides along when
 * `start <= boundary < end`, plus the tail fold at `boundary === total`. The rule used to
 * admit *every* seam in the file to the newest page whenever that page reached the end of
 * the transcript — six folds from six different moments, all handed to a page that held one
 * of their messages, drawn together as one stack under its single turn.
 */
export function transcriptPage(transcript: SessionTranscript, end: number, limit: number): MessagePage {
	const total = transcript.messages.length;
	const clampedEnd = Math.min(Math.max(Math.trunc(end), 0), total);
	const start = Math.max(0, clampedEnd - Math.max(1, Math.trunc(limit)));
	// A turn number counts user messages, so the page needs the count it did not paint.
	const turnOffset = transcript.messages.slice(0, start).filter((message) => message.role === "user").length;
	const compactions = transcript.compactions
		// `boundary === start` is the fold immediately above this page's first message, so it
		// rides along; `boundary === total` is the fold that swallowed the tail, and it can
		// only be drawn by the page that reaches the end.
		.filter(
			(seam) =>
				seam.boundary >= start &&
				(seam.boundary < clampedEnd || (clampedEnd === total && seam.boundary === total)),
		)
		.map(compactionRecordOf);
	return {
		messages: transcript.messages.slice(start, clampedEnd),
		compactions,
		hasMore: start > 0,
		oldestOffset: start,
		turnOffset,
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

/** The header shape pi writes today; a fork keeps whatever version it read. */
const CURRENT_SESSION_VERSION = 3;

/**
 * A session id in pi's shape: a UUIDv7, so ids sort by the millisecond they were minted.
 *
 * pi accepts any id matching `[A-Za-z0-9][A-Za-z0-9._-]*`, but a v7 keeps a forked session
 * in the same order as the file it came from, which is what the session selector sorts on.
 */
function newSessionId(): string {
	const bytes = randomBytes(16);
	bytes.writeUIntBE(Date.now(), 0, 6);
	bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x70;
	bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
	const hex = bytes.toString("hex");
	return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
}

export interface ForkedSession {
	/** The new session file. */
	path: string;
	id: string;
	/** How many message entries the fork actually kept. */
	kept: number;
}

/**
 * Copies a session into a new file, dropping its last `dropTurns` turns.
 *
 * This is pi's own fork header (`parentSession` pointing at the source) with the tail cut
 * off, which is what makes "ask this again differently" real: the new conversation has the
 * history up to that turn as its own on-disk record, so the original is untouched and both
 * can be resumed independently.
 */
export async function forkSessionFile(
	agentDir: string,
	source: string,
	dropTurns: number,
): Promise<ForkedSession> {
	const file = await sessionFileIn(agentDir, source);
	const id = newSessionId();
	const target = join(dirname(file), `${new Date().toISOString().replace(/[:.]/g, "-")}_${id}.jsonl`);
	const cut = await cutLineOf(file, dropTurns);

	const lines = createInterface({ input: createReadStream(file, "utf8"), crlfDelay: Infinity });
	// `wx` refuses an existing path, so a fork can never overwrite a session.
	const out = createWriteStream(target, { flags: "wx" });
	let wroteHeader = false;
	let line = 0;
	let kept = 0;

	try {
		for await (const entry of lines) {
			if (entry.trim().length === 0) continue;
			let parsed: TranscriptEntryLine;
			try {
				parsed = JSON.parse(entry) as TranscriptEntryLine;
			} catch {
				line += 1;
				continue;
			}

			if (!wroteHeader) {
				if (parsed.type !== "session") throw HttpError.refused("this file is not a session");
				const header = {
					type: "session",
					version: typeof parsed.version === "number" ? parsed.version : CURRENT_SESSION_VERSION,
					id,
					timestamp: new Date().toISOString(),
					cwd: parsed.cwd ?? "",
					parentSession: file,
				};
				out.write(`${JSON.stringify(header)}\n`);
				wroteHeader = true;
				line += 1;
				continue;
			}

			if (cut !== null && line >= cut) break;
			if (parsed.type === "message") kept += 1;
			out.write(`${entry.trimEnd()}\n`);
			line += 1;
		}
	} finally {
		lines.close();
		out.end();
	}

	await finished(out);
	return { path: target, id, kept };
}

/**
 * The line a fork stops at: the first `message` entry of the turn being dropped.
 *
 * A turn is delimited by its user message, and the operator forks a turn they can see, so
 * counting user messages from the end is what keeps "this turn" and "this line" agreeing
 * even when the console paints only the newest page. `null` means the whole file is kept.
 */
async function cutLineOf(file: string, dropTurns: number): Promise<number | null> {
	if (dropTurns <= 0) return null;
	const lines = createInterface({ input: createReadStream(file, "utf8"), crlfDelay: Infinity });
	const starts: number[] = [];
	let line = 0;
	try {
		for await (const entry of lines) {
			if (entry.trim().length === 0) continue;
			let parsed: TranscriptEntryLine;
			try {
				parsed = JSON.parse(entry) as TranscriptEntryLine;
			} catch {
				line += 1;
				continue;
			}
			const message = parsed.type === "message" ? messageOf(parsed.message) : null;
			if (message?.role === "user") starts.push(line);
			line += 1;
		}
	} finally {
		lines.close();
	}
	const index = starts.length - dropTurns;
	return index <= 0 ? 0 : (starts[index] ?? null);
}

/** Deletes a session file, refusing paths outside the agent's session tree. */
export async function deleteSessionFile(agentDir: string, path: string): Promise<void> {
	await unlink(await sessionFileIn(agentDir, path));
}
