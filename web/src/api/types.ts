/**
 * Types for the browser side of the console: the wire contract in `shared/types.ts`
 * plus the view state the transcript renders from.
 *
 * The contract names are listed one by one rather than re-exported wholesale: the browser
 * takes the wire types it renders, and a new one has to be opted in here to reach it.
 */

import type { ImageAttachment } from "../../../shared/types.ts";

export type {
	AssistantEvent,
	AuthState,
	BootstrapPayload,
	BridgeEvent,
	CommandInfo,
	CompactionRecord,
	ContentBlock,
	ContextUsage,
	CredentialSource,
	DiffPayload,
	ExtensionRequest,
	ExtensionResponse,
	FileEntry,
	FsEntry,
	FsListing,
	ImageAttachment,
	LiveSession,
	McpServerView,
	MessagePage,
	ModelChoice,
	ModelCostInput,
	ModelOverrideInput,
	PiAssistantMessage,
	PiEvent,
	PiMessage,
	PiToolResultMessage,
	PiUsage,
	PreflightChange,
	PreflightLevel,
	PreflightReport,
	ProjectConfigSnapshot,
	ProjectFileView,
	ProjectInfo,
	ProjectSessions,
	ProviderCatalogEntry,
	ProviderInput,
	ProviderProbe,
	ProviderProbeInput,
	ProviderSnapshot,
	ProviderView,
	QueueMode,
	SessionState,
	SessionStats,
	SessionSummary,
	SettingField,
	SettingScope,
	SettingsSnapshot,
	SkillSource,
	SkillView,
	Theme,
	ThinkingLevel,
	ToolCallBlock,
	WorkspaceInfo,
} from "../../../shared/types.ts";

export type ToolStatus = "preparing" | "running" | "ok" | "error" | "cancelled";

/**
 * A call's arguments in the shape the transcript renders them, for the tools worth
 * showing structurally (a diff beats a JSON blob). Everything else keeps `argumentsText`.
 */
export type ToolArgumentView =
	| { kind: "edit"; path: string; hunks: { old: string; new: string }[] }
	| { kind: "write"; path: string; content: string }
	| { kind: "command"; command: string }
	/** A subagent: which agent, and the task it was given. */
	| { kind: "subagent"; agent: string; label?: string; task: string; background: boolean }
	/** Web queries, and how many results each was asked for. */
	| { kind: "search"; queries: string[]; limit?: number }
	/** A diagnostics sweep: which server, over what, in which mode. */
	| { kind: "diagnostics"; source: string; scope?: string; mode?: string; paths: string[] };

export interface ToolCallView {
	id: string;
	name: string;
	/** One-line description: the shell command, path, or first argument. */
	summary: string;
	argumentsText: string;
	output: string;
	status: ToolStatus;
	durationMs?: number;
	/** Bytes of streamed tool arguments received so far, while preparing. */
	argumentBytes?: number;
	/** Structured arguments, when this tool has a faithful rendering. */
	view?: ToolArgumentView;
	/** File paths this call named, so a turn can summarize what it touched. */
	paths?: string[];
}

/** A failed request, decomposed for the error card instead of a wall of text. */
export interface ConsoleError {
	/** Readable headline, e.g. 请求被供应商拒绝 (401). */
	title: string;
	/** One line of context under the headline. */
	detail?: string;
	/** URLs found in the message, shown as real links. */
	links: string[];
	/** The message exactly as it arrived. */
	raw: string;
	/** True when sending the same prompt again could plausibly work. */
	retryable: boolean;
	/** What failed: a request, a compaction, or the link to pi. */
	kind: "request" | "compaction" | "connection";
}

export type TimelineEntry =
	| { id: string; kind: "thinking"; text: string; streaming?: boolean }
	| { id: string; kind: "markdown"; text: string }
	| { id: string; kind: "tool"; tool: ToolCallView }
	| { id: string; kind: "bash"; command: string; output: string; exitCode?: number; cancelled?: boolean }
	| { id: string; kind: "notice"; level: "info" | "warn" | "error"; text: string }
	| { id: string; kind: "error"; error: ConsoleError }
	| {
			id: string;
			kind: "compaction";
			reason: string;
			tokensBefore?: number;
			tokensAfter?: number;
			/** The summary pi replaced the earlier turns with. */
			summary?: string;
			/**
			 * A fold the console watched happen. `running` while pi is folding — the line spins —
			 * and `done` once the summary is in hand, which is the only state with something to
			 * open. History read from a file is always `done`.
			 */
			state?: "running" | "done";
			/** A fold that stopped without folding anything. */
			aborted?: boolean;
		};

export interface Turn {
	id: string;
	index: number;
	userPrompt: string;
	/** Image data retained by pi in its message history, for replaying the original question. */
	promptImages?: ImageAttachment[];
	entries: TimelineEntry[];
	status: "streaming" | "done" | "error";
	elapsedMs: number;
	/** Wall clock at turn start, used for the live elapsed readout. */
	startedAt: number;
	/**
	 * Where this turn starts in the session file, in message entries. Only a turn painted from
	 * the file has one; it is what lets the five-turn window say where it now begins.
	 */
	offset?: number;
	model?: string;
	/** True when the turn was stopped by 中止 instead of finishing on its own. */
	aborted?: boolean;
}
