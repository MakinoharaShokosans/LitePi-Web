/**
 * The session contract: what a session is, what it has spent, and the transcript it holds.
 *
 * A session is a pi process plus the session file it writes, so this module carries both the
 * state `get_state` reports and the messages a page of that file reads back.
 */

import type { ThinkingLevel } from "./common.ts";

export interface SessionSummary {
	path: string;
	id: string;
	cwd: string;
	name?: string;
	/** First user message, trimmed for the sidebar. */
	preview: string;
	messageCount: number;
	/** ISO timestamp of the newest entry. */
	updatedAt: string;
}

/** What a session has spent so far, per its own pi process. */
export interface SessionUsage {
	tokens: number;
	cost: number;
}

/** A session that has a pi process of its own behind it right now. */
export interface LiveSession {
	/** Absolute session file, the key every browser request carries. */
	path: string;
	/** True while that session is mid-turn, in any tab. */
	busy: boolean;
	/** When the process started; a session with no file yet is dated from here. */
	startedAt: number;
	/** Absent until the process reported its first stats. */
	usage?: SessionUsage;
	/** Tab that started the turn in flight, so another tab can name it. */
	origin?: string;
}

/** One file of a turn's change set, as the transcript's review panel shows it. */
export interface FileDiff {
	/** Workspace-relative path. */
	path: string;
	/** Unified diff text; empty when the file is new and untracked. */
	diff: string;
	insertions: number;
	deletions: number;
	/** False when the file cannot be put back: no git, untracked, or outside the repo. */
	revertable: boolean;
}

/** A turn's review payload: the diffs plus whether the workspace can be reverted. */
export interface DiffPayload {
	git: boolean;
	files: FileDiff[];
}

/** One page of an older conversation, read from the session file. */
export interface MessagePage {
	messages: PiMessage[];
	compactions: CompactionRecord[];
	/** False when this page starts at the first surviving entry. */
	hasMore: boolean;
	/** Offset to pass as `before` for the next page; 0 when there is none. */
	oldestOffset: number;
	/**
	 * How many user messages the file holds before this page, so a turn's `#N` counts from
	 * the start of the conversation instead of from the start of what happens to be painted.
	 */
	turnOffset: number;
}

/** An image attached to a prompt; `data` is base64 without the data URL prefix. */
export interface ImageAttachment {
	data: string;
	mimeType: string;
	name: string;
}

export interface ModelChoice {
	provider: string;
	id: string;
	name: string;
	api: string;
	contextWindow: number;
	reasoning: boolean;
}

export interface ContextUsage {
	tokens: number | null;
	contextWindow: number;
	percent: number | null;
}

export interface SessionStats {
	sessionFile?: string;
	sessionId: string;
	userMessages: number;
	assistantMessages: number;
	toolCalls: number;
	toolResults: number;
	totalMessages: number;
	tokens: { input: number; output: number; cacheRead: number; cacheWrite: number; total: number };
	cost: number;
	contextUsage?: ContextUsage;
}

/** How pi delivers queued steering or follow-up messages. */
export type QueueMode = "all" | "one-at-a-time";

export interface SessionState {
	sessionId: string;
	sessionFile?: string;
	sessionName?: string;
	model?: ModelChoice;
	thinkingLevel: ThinkingLevel;
	isStreaming: boolean;
	isCompacting: boolean;
	autoCompactionEnabled: boolean;
	steeringMode?: QueueMode;
	followUpMode?: QueueMode;
	/**
	 * pi answers `get_state` without an auto-retry flag: the console knows only what it
	 * itself last set on this process, so `undefined` means "whatever pi started with".
	 */
	autoRetryEnabled?: boolean;
	messageCount: number;
	pendingMessageCount: number;
}

export interface CommandInfo {
	name: string;
	description?: string;
	source: "extension" | "prompt" | "skill";
}

// ---------------------------------------------------------------------------
// Messages (subset of AgentMessage that the console renders)
// ---------------------------------------------------------------------------

export interface TextBlock {
	type: "text";
	text: string;
}

export interface ThinkingBlock {
	type: "thinking";
	thinking: string;
	redacted?: boolean;
}

export interface ToolCallBlock {
	type: "toolCall";
	id: string;
	name: string;
	arguments: Record<string, unknown>;
}

export type ContentBlock = TextBlock | ThinkingBlock | ToolCallBlock | { type: "image"; mimeType?: string; data?: string };

export interface PiUserMessage {
	role: "user";
	content: string | ContentBlock[];
	timestamp: number;
}

export interface PiAssistantMessage {
	role: "assistant";
	content: ContentBlock[];
	provider?: string;
	model?: string;
	stopReason?: string;
	errorMessage?: string;
	usage?: PiUsage;
	timestamp: number;
}

export interface PiToolResultMessage {
	role: "toolResult";
	toolCallId: string;
	toolName: string;
	content: ContentBlock[];
	isError?: boolean;
	timestamp: number;
}

export interface PiBashExecutionMessage {
	role: "bashExecution";
	command: string;
	output: string;
	exitCode?: number;
	cancelled?: boolean;
	timestamp: number;
}

export type PiMessage = PiUserMessage | PiAssistantMessage | PiToolResultMessage | PiBashExecutionMessage;

export interface PiUsage {
	input: number;
	output: number;
	cacheRead: number;
	cacheWrite: number;
	totalTokens: number;
	cost: { total: number };
}

/** A compaction that already happened: the seam pi cut between earlier turns and now. */
export interface CompactionRecord {
	/** Epoch milliseconds of the entry that folded the context. */
	at: number;
	/**
	 * How many message entries of the file came before the seam.
	 *
	 * This is the seam's position, in the same index space as `oldestOffset`: it says where in
	 * the transcript the fold happened, which a timestamp can only approximate. A fold that
	 * happened in the middle of a turn belongs in the middle of that turn.
	 */
	offset: number;
	summary: string;
	tokensBefore?: number;
	/** What the context weighed after the fold, when the entry recorded it. */
	tokensAfter?: number;
}
