/**
 * The session files the bridge is allowed to write: which path may be touched, and the three
 * writes — a rename entry, a fork and a delete.
 */

import { randomBytes } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { appendFile, realpath, unlink } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";
import { createInterface } from "node:readline";
import { finished } from "node:stream/promises";
import { HttpError } from "../http/http-error.ts";
import { messageOf, type SessionEntryLine, type TranscriptEntryLine } from "./format.ts";

/**
 * The path a write may touch: a `.jsonl` file inside the agent's session tree.
 *
 * The path comes from the browser, so it is refused rather than trusted: `realpath`
 * makes a symlink inside the tree resolve to its target and fail the confinement
 * check when that target is somewhere else.
 */
export async function sessionFileIn(agentDir: string, path: string): Promise<string> {
	const root = await realpath(resolve(agentDir, "sessions"));
	const file = await realpath(resolve(path));
	if (!file.startsWith(`${root}${sep}`) || !file.endsWith(".jsonl")) {
		throw HttpError.refused("refusing to touch a file outside the session directory");
	}
	return file;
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
