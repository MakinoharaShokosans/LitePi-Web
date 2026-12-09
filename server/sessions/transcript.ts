/**
 * Parsing one session file into the transcript the console paints, with no pi process
 * behind it: its messages, its compaction seams and the counts of what it holds.
 */

import { createReadStream } from "node:fs";
import { basename } from "node:path";
import { createInterface } from "node:readline";
import type { CompactionRecord, PiMessage, ThinkingLevel } from "../../shared/types.ts";
import { sessionFileIn } from "./files.ts";
import { messageOf, type SessionHeader, type TranscriptEntryLine } from "./format.ts";
import { createFileMemo, TRANSCRIPT_MEMO_CAPACITY } from "./read-cache.ts";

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

const THINKING_LEVELS: readonly string[] = ["off", "minimal", "low", "medium", "high", "xhigh", "max"];

function thinkingLevelOf(value: unknown): ThinkingLevel | undefined {
	return typeof value === "string" && THINKING_LEVELS.includes(value) ? (value as ThinkingLevel) : undefined;
}

/** A `compaction` entry, stamped with how many messages came before the seam. */
function compactionOf(entry: TranscriptEntryLine, boundary: number): TranscriptCompaction | null {
	if (typeof entry.summary !== "string") return null;
	const at = entry.timestamp === undefined ? Number.NaN : Date.parse(entry.timestamp);
	if (Number.isNaN(at)) return null;
	return {
		at,
		offset: boundary,
		summary: entry.summary,
		boundary,
		...(typeof entry.tokensBefore === "number" ? { tokensBefore: entry.tokensBefore } : {}),
		...(typeof entry.tokensAfter === "number" ? { tokensAfter: entry.tokensAfter } : {}),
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
 * Transcripts keyed by file and its stamp.
 *
 * Paging was the cost this fixes: every page re-parsed the whole file, so a 34 MB
 * conversation paid 146 ms and a full copy of its messages per click, and opening a session
 * paid it again in the bootstrap.
 */
const transcripts = createFileMemo<SessionTranscript | null>(TRANSCRIPT_MEMO_CAPACITY);

/**
 * The transcript of one session file, or null when there is nothing this bridge may read:
 * a path outside `<agentDir>/sessions`, a missing file (a session before its first
 * message), or a file that does not start with a session header.
 */
export async function readTranscript(agentDir: string, path: string): Promise<SessionTranscript | null> {
	const file = await sessionFileIn(agentDir, path).catch(() => null);
	if (file === null) return null;
	return transcripts.read(file, (target) => parseTranscript(target));
}
