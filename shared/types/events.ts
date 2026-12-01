/**
 * Frames that arrive on the session event stream: pi's own RPC events, and the bridge's.
 *
 * The stream echoes what pi sends, so the shapes here are pi's; the console narrows them
 * into its own view model before any of it is painted.
 */

import type { ThinkingLevel } from "./common.ts";
import type { PiMessage, PiToolResultMessage, PiUsage } from "./session.ts";

// ---------------------------------------------------------------------------
// Events streamed by pi's RPC mode (only the shapes the console consumes)
// ---------------------------------------------------------------------------

export type AssistantEvent =
	| { type: "start" }
	| { type: "text_start"; contentIndex: number }
	| { type: "text_delta"; contentIndex: number; delta: string }
	| { type: "text_end"; contentIndex: number; content: string }
	| { type: "thinking_start"; contentIndex: number }
	| { type: "thinking_delta"; contentIndex: number; delta: string }
	| { type: "thinking_end"; contentIndex: number; content: string }
	| { type: "toolcall_start"; contentIndex: number; id: string; toolName: string }
	| { type: "toolcall_delta"; contentIndex: number; delta: string }
	| { type: "toolcall_end"; contentIndex: number }
	| { type: "done"; reason: string }
	| { type: "error"; reason: string };

export type PiEvent =
	| { type: "agent_start" }
	| { type: "agent_end"; messages: PiMessage[]; willRetry: boolean }
	| { type: "agent_settled"; aborted: boolean }
	| { type: "turn_start" }
	| { type: "turn_end"; message: PiMessage; toolResults: PiToolResultMessage[] }
	| { type: "message_start"; message: PiMessage }
	| { type: "message_update"; usage: PiUsage; assistantMessageEvent: AssistantEvent }
	| { type: "message_end"; message: PiMessage }
	| {
			type: "tool_execution_start";
			toolCallId: string;
			toolName: string;
			args: unknown;
	  }
	| {
			type: "tool_execution_update";
			toolCallId: string;
			toolName: string;
			partialResult: unknown;
	  }
	| {
			type: "tool_execution_end";
			toolCallId: string;
			toolName: string;
			result: unknown;
			isError: boolean;
			durationMs?: number;
	  }
	| { type: "queue_update"; steering: string[]; followUp: string[] }
	| { type: "compaction_start"; reason: string }
	| {
			type: "compaction_end";
			reason: string;
			result?: { tokensBefore?: number; tokensAfter?: number; estimatedTokensAfter?: number; summary?: string };
			aborted: boolean;
			willRetry: boolean;
			errorMessage?: string;
	  }
	| { type: "auto_retry_start"; attempt: number; maxAttempts: number; delayMs: number; errorMessage: string }
	| { type: "auto_retry_end"; success: boolean; attempt: number; finalError?: string }
	| { type: "session_info_changed"; name?: string }
	| { type: "thinking_level_changed"; level: ThinkingLevel }
	| { type: "bash_execution_update"; id?: string; delta: string }
	| ({ type: "extension_ui_request" } & ExtensionRequest)
	| ExtensionSignal;

/**
 * What an extension writes into a slot instead of asking a question.
 *
 * pi emits these in RPC mode for the TUI's decorations: a status line entry, a widget panel, a
 * window title, the editor's text. None of them expects a reply, and none of them is an event —
 * each owns a key until the extension clears it, so a console has to keep them as state.
 */
export type ExtensionSignal = (
	| { type: "extension_ui_request"; id: string; method: "setStatus"; statusKey: string; statusText?: string }
	| { type: "extension_ui_request"; id: string; method: "setTitle"; title: string }
	| {
			type: "extension_ui_request";
			id: string;
			method: "setWidget";
			widgetKey: string;
			widgetLines?: string[];
			widgetPlacement?: string;
	  }
	| { type: "extension_ui_request"; id: string; method: "set_editor_text"; text: string }
) & {
	/** Session that wrote it; cleared with the rest of the paint when the session on screen moves. */
	session?: string;
};

export type ExtensionRequest = (
	| { id: string; method: "select"; title: string; options: string[]; timeout?: number }
	| { id: string; method: "confirm"; title: string; message: string; timeout?: number }
	| { id: string; method: "input"; title: string; placeholder?: string; timeout?: number }
	| { id: string; method: "editor"; title: string; prefill?: string }
	| { id: string; method: "notify"; message: string; notifyType?: "info" | "warning" | "error" }
) & {
	/** Session that raised it; a dialog from a session on screen leaves this unset. */
	session?: string;
};

export interface ExtensionResponse {
	id: string;
	value?: string;
	confirmed?: boolean;
	cancelled?: true;
	/** Session that asked, so an answer reaches it even when another one is on screen. */
	session?: string;
}

/**
 * Frames the bridge itself emits alongside pi's session events, so several
 * browser tabs showing the same workspace cannot drift apart.
 */
export type BridgeEvent =
	/** The session list of a workspace changed: one was created, renamed or deleted. */
	| { type: "sessions_changed"; workspace: string }
	| { type: "workspaces_changed" }
	/** `models.json` or `auth.json` was written, possibly by another tab. */
	| { type: "config_changed" };
