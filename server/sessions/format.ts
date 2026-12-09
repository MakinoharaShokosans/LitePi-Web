/**
 * The on-disk format of a pi session file: a JSONL header line plus append-only entries.
 *
 * Three readers walk those lines — the sidebar summary, the painted transcript and a fork —
 * so the shapes they share, and the one message guard, live here instead of in each of them.
 */

import type { PiMessage } from "../../shared/types.ts";

export interface SessionHeader {
	type: "session";
	id?: string;
	timestamp?: string;
	cwd?: string;
}

export interface SessionEntryLine {
	type?: string;
	id?: string;
	timestamp?: string;
	name?: string;
	message?: { role?: string; content?: unknown };
}

/** Every kind of line a read-only transcript understands; anything else is skipped. */
export interface TranscriptEntryLine {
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
	tokensAfter?: number;
}

const MESSAGE_ROLES = new Set(["user", "assistant", "toolResult", "bashExecution"]);

/**
 * One `message` entry of a session file, or null when the line is not a message.
 *
 * A message without a role or a timestamp cannot be placed in a turn, so it is dropped
 * like an unreadable line instead of reaching the transcript and breaking the paint.
 */
export function messageOf(value: unknown): PiMessage | null {
	if (typeof value !== "object" || value === null) return null;
	const candidate = value as { role?: unknown; timestamp?: unknown };
	if (typeof candidate.role !== "string" || !MESSAGE_ROLES.has(candidate.role)) return null;
	if (typeof candidate.timestamp !== "number") return null;
	return value as PiMessage;
}
