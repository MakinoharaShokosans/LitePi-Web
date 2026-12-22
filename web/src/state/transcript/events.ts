/**
 * pi's event stream as reducer transitions: one delta at a time, one event at a time, and one
 * frame's worth in arrival order.
 *
 * The three rules that hold the transcript together live here: a later frame closes what it
 * supersedes, a tool card opens before its result arrives, and nothing invents a run state
 * pi did not report.
 */

import type { AssistantEvent, ExtensionRequest, PiEvent } from "../../api/types.ts";
import { foldNotice } from "../store/notices.ts";
import { sessionLabel } from "../model/labels.ts";
import type { ConsoleState, ExtensionNotice } from "../model/types.ts";
import {
	appendError,
	appendMarkdown,
	appendNotice,
	appendThinking,
	closeAllTurns,
	finalizeStreaming,
	lastToolId,
	newTurn,
	nextTurnIndex,
	beginCompactionSeam,
	clearCompactionSeam,
	endCompactionSeam,
	upsertTool,
	withActiveTurn,
	withCompactionTarget,
	withSessionFlag,
} from "./turns.ts";
import { promptImages, promptText, toolEntry, toolOutputText } from "./wire.ts";

/** One streaming frame from the model: its text, its thinking, or the tool call it is building. */
function applyDelta(state: ConsoleState, delta: AssistantEvent): ConsoleState {
	switch (delta.type) {
		case "thinking_delta":
			return withActiveTurn(state, (turn) => appendThinking(turn, delta.delta));
		case "thinking_end":
			return withActiveTurn(state, (turn) => finalizeStreaming(turn));
		case "text_delta":
			return withActiveTurn(state, (turn) => appendMarkdown(turn, delta.delta));
		case "toolcall_start":
			return withActiveTurn(state, (turn) =>
				upsertTool(turn, delta.id, (tool) => ({ ...tool, name: delta.toolName, summary: delta.toolName })),
			);
		case "toolcall_delta":
			return withActiveTurn(state, (turn) =>
				upsertTool(turn, lastToolId(turn) ?? "unknown", (tool) => ({
					...tool,
					argumentBytes: (tool.argumentBytes ?? 0) + delta.delta.length,
				})),
			);
		case "error":
			return withActiveTurn(state, (turn) => appendError(turn, "模型调用失败，没有更多信息"));
		default:
			return state;
	}
}

export function applyEvent(state: ConsoleState, event: PiEvent): ConsoleState {
	switch (event.type) {
		case "agent_start":
			return {
				...withSessionFlag(state, "running"),
				// pi owns the run state: the send stops being pending here, not when the button was pressed.
				pending: false,
				running: true,
			};

		case "message_start": {
			const message = event.message;
			if (message.role === "user") {
				if (state.pendingEchoTurnId !== null) {
					return { ...state, pendingEchoTurnId: null, running: true };
				}
				const prompt = promptText(message);
				if (prompt.length === 0) return { ...state, running: true };
				const turn = newTurn(nextTurnIndex(state), prompt);
				const images = promptImages(message);
				return {
					...state,
					turns: [...state.turns, images.length > 0 ? { ...turn, promptImages: images } : turn],
					activeTurnId: turn.id,
					running: true,
				};
			}
			if (message.role === "assistant") {
				if (state.activeTurnId === null) {
					const turn = newTurn(nextTurnIndex(state), "");
					return { ...state, turns: [...state.turns, turn], activeTurnId: turn.id };
				}
				return withActiveTurn(state, (turn) => finalizeStreaming(turn));
			}
			return state;
		}

		case "message_update":
			// The stream is wire input: a pi binary older than this console sends a
			// message_update without the delta, and a missing field must not blank the page.
			return event.assistantMessageEvent === undefined
				? state
				: applyDelta(state, event.assistantMessageEvent);

		case "message_end": {
			const message = event.message;
			if (message.role !== "assistant") return state;
			return withActiveTurn(state, (turn) => {
				const closed = finalizeStreaming(turn);
				const withModel = message.model ? { ...closed, model: message.model } : closed;
				if (message.stopReason === "error" && message.errorMessage) {
					return { ...appendError(withModel, message.errorMessage), status: "error" };
				}
				return withModel;
			});
		}

		case "tool_execution_start":
			return withActiveTurn(state, (turn) =>
				upsertTool(turn, event.toolCallId, () => toolEntry(event.toolCallId, event.toolName, event.args, "running")),
			);

		case "tool_execution_update":
			return withActiveTurn(state, (turn) =>
				upsertTool(turn, event.toolCallId, (tool) => ({
					...tool,
					status: "running",
					output: toolOutputText(event.partialResult) || tool.output,
				})),
			);

		case "tool_execution_end":
			return withActiveTurn(state, (turn) =>
				upsertTool(turn, event.toolCallId, (tool) => ({
					...tool,
					status: event.isError ? "error" : "ok",
					output: toolOutputText(event.result) || tool.output,
					...(event.durationMs !== undefined ? { durationMs: event.durationMs } : {}),
				})),
			);

		case "turn_end":
			return withActiveTurn(state, (turn) => finalizeStreaming(turn));

		case "agent_end": {
			if (!event.willRetry) return state;
			return withActiveTurn(state, (turn) => appendNotice(turn, "warn", "请求失败，正在自动重试..."));
		}

		case "agent_settled": {
			// The run that just settled, not any turn that ever failed: `closeAllTurns` keeps an
			// old error on its row, so a `some` over the transcript flagged every later run as
			// failed until the session was repainted.
			const failed = state.turns.at(-1)?.status === "error";
			const indexedSession = state.session?.sessionFile
				? state.projects.flatMap((project) => project.sessions).find((entry) => entry.path === state.session?.sessionFile)
				: undefined;
			const sessionTitle = state.session?.sessionName?.trim() || (indexedSession ? sessionLabel(indexedSession) : "当前会话");
			const completedNotice = !failed && !event.aborted
				? {
						id: `turn-complete-${Date.now()}`,
						message: `${sessionTitle} 对话已完成一轮`,
						notifyType: "info" as const,
						session: state.session?.sessionFile,
						count: 1,
					}
				: null;
			return {
				...withSessionFlag(state, failed ? "error" : "done"),
				running: false,
				pending: false,
				pendingEchoTurnId: null,
				turns: closeAllTurns(state.turns, event.aborted),
				notices: completedNotice === null ? state.notices : foldNotice(state.notices, completedNotice),
				...(event.aborted ? { queued: { steering: [], followUp: [] } } : {}),
			};
		}

		case "compaction_start":
			// The seam goes in where the work stopped, so the reader can see which stretch of it
			// the fold took; it spins until the summary arrives.
			return {
				...withCompactionTarget(state, (turn) => beginCompactionSeam(turn, event.reason)),
				session: state.session ? { ...state.session, isCompacting: true } : state.session,
			};

		case "compaction_end": {
			const next = {
				...state,
				session: state.session ? { ...state.session, isCompacting: false } : state.session,
			};
			const done = {
				...(event.result?.tokensBefore !== undefined ? { tokensBefore: event.result.tokensBefore } : {}),
				...((event.result?.estimatedTokensAfter ?? event.result?.tokensAfter) !== undefined
					? { tokensAfter: event.result?.estimatedTokensAfter ?? event.result?.tokensAfter }
					: {}),
				...(event.result?.summary !== undefined ? { summary: event.result.summary } : {}),
			};
			if (event.errorMessage) {
				// A fold that failed folded nothing: the spinner would be a lie, so it goes and the
				// error takes its place.
				return withCompactionTarget(next, (turn) =>
					appendError(clearCompactionSeam(finalizeStreaming(turn)), `压缩失败：${event.errorMessage}`),
				);
			}
			return withCompactionTarget(next, (turn) =>
				endCompactionSeam(finalizeStreaming(turn), event.reason, event.aborted ? { ...done, aborted: true } : done),
			);
		}

		case "auto_retry_start":
			return withActiveTurn(state, (turn) =>
				appendNotice(turn, "warn", `第 ${event.attempt}/${event.maxAttempts} 次重试 · ${event.errorMessage}`),
			);

		case "auto_retry_end":
			return withActiveTurn(state, (turn) =>
				event.success
					? appendNotice(turn, "info", "重试成功")
					: appendError(turn, event.finalError ?? "重试失败"),
			);

		case "queue_update":
			return {
				...state,
				// A prompt pi reports in its queue has arrived, even when it starts no turn of its own.
				pending: false,
				queued: { steering: [...event.steering], followUp: [...event.followUp] },
			};

		case "session_info_changed":
			return {
				...state,
				session: state.session ? { ...state.session, sessionName: event.name } : state.session,
			};

		case "thinking_level_changed":
			return {
				...state,
				session: state.session ? { ...state.session, thinkingLevel: event.level } : state.session,
			};

		case "extension_ui_request": {
			// A notification is an event and a decoration is a slot, so neither joins the queue of
			// dialogs: an unread toast must not be in front of a turn that is waiting for an answer.
			if (event.method === "notify") {
				const notice: ExtensionNotice = {
					id: event.id,
					message: event.message,
					notifyType: event.notifyType,
					session: event.session,
					count: 1,
				};
				return { ...state, notices: foldNotice(state.notices, notice) };
			}
			if (event.method === "setStatus") {
				return {
					...state,
					extensionStatus: putSlot(state.extensionStatus, event.statusKey, event.statusText),
				};
			}
			if (event.method === "setWidget") {
				return {
					...state,
					extensionWidgets: putSlot(state.extensionWidgets, event.widgetKey, event.widgetLines),
				};
			}
			if (event.method === "setTitle") {
				return { ...state, extensionTitle: event.title.trim() === "" ? null : event.title };
			}
			if (event.method === "set_editor_text") {
				// pi's `setEditorText` replaces the editor, so it replaces the draft here too.
				return { ...state, draft: event.text };
			}
			if (
				event.method !== "select" &&
				event.method !== "confirm" &&
				event.method !== "input" &&
				event.method !== "editor"
			) {
				return state;
			}
			const request = event as ExtensionRequest;
			return { ...state, extensions: [...state.extensions, request] };
		}

		default:
			return state;
	}
}

/**
 * One keyed slot, written or cleared: pi's `setStatus` and `setWidget` take a value that may be
 * absent, and an absent one is the extension saying "nothing to show here any more".
 */
function putSlot<T>(slots: Record<string, T>, key: string, value: T | undefined): Record<string, T> {
	const next = { ...slots };
	if (value === undefined || (typeof value === "string" && value.trim() === "")) delete next[key];
	else next[key] = value;
	return next;
}

/** One frame worth of events, folded in order; the transport queues them. */
export function applyEvents(state: ConsoleState, events: PiEvent[]): ConsoleState {
	return events.reduce(applyEvent, state);
}
