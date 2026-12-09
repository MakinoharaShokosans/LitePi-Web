/** pi's session state as the bridge reads it, and the console shapes it is painted as. */
import { basename } from "node:path";
import type {
	ModelChoice,
	QueueMode,
	SessionState,
	SessionStats,
	ThinkingLevel,
} from "../../../shared/types.ts";
import type { SessionTranscript } from "../../sessions/index.ts";

export interface RawModel {
	provider: string;
	id: string;
	name?: string;
	contextWindow?: number;
	reasoning?: boolean;
}

export interface RawSessionState {
	sessionId: string;
	sessionFile?: string;
	sessionName?: string;
	model?: RawModel;
	thinkingLevel: ThinkingLevel;
	isStreaming: boolean;
	isCompacting: boolean;
	autoCompactionEnabled: boolean;
	steeringMode?: QueueMode;
	followUpMode?: QueueMode;
	messageCount: number;
	pendingMessageCount: number;
}

export function toModelChoice(model: RawModel): ModelChoice {
	return {
		provider: model.provider,
		id: model.id,
		name: model.name ?? model.id,
		api: "rpc",
		contextWindow: model.contextWindow ?? 0,
		reasoning: model.reasoning ?? false,
	};
}

export function toSessionState(state: RawSessionState): SessionState {
	return {
		sessionId: state.sessionId,
		...(state.sessionFile !== undefined ? { sessionFile: state.sessionFile } : {}),
		...(state.sessionName !== undefined ? { sessionName: state.sessionName } : {}),
		...(state.model !== undefined ? { model: toModelChoice(state.model) } : {}),
		thinkingLevel: state.thinkingLevel,
		isStreaming: state.isStreaming,
		isCompacting: state.isCompacting,
		autoCompactionEnabled: state.autoCompactionEnabled,
		...(state.steeringMode !== undefined ? { steeringMode: state.steeringMode } : {}),
		...(state.followUpMode !== undefined ? { followUpMode: state.followUpMode } : {}),
		messageCount: state.messageCount,
		pendingMessageCount: state.pendingMessageCount,
	};
}

/**
 * The state a session file can still describe.
 *
 * The file knows its identity, name, model and thinking level when they were recorded;
 * everything that only a live process knows — streaming, compaction, queued messages —
 * is neutral, because nothing is running.
 */
export function stateFromTranscript(
	sessionFile: string,
	transcript: SessionTranscript | null,
): SessionState {
	const model = transcript?.model;
	return {
		sessionId: transcript?.id ?? basename(sessionFile, ".jsonl"),
		sessionFile,
		...(transcript?.name !== undefined ? { sessionName: transcript.name } : {}),
		...(model !== undefined ? { model: toModelChoice(model) } : {}),
		thinkingLevel: transcript?.thinkingLevel ?? "off",
		isStreaming: false,
		isCompacting: false,
		autoCompactionEnabled: true,
		messageCount: transcript?.messages.length ?? 0,
		pendingMessageCount: 0,
	};
}

/** The stats a session file can still describe; what only a process counts stays zero. */
export function statsFromTranscript(
	sessionFile: string,
	transcript: SessionTranscript | null,
): SessionStats {
	const counts = transcript?.counts;
	return {
		...(sessionFile.length > 0 ? { sessionFile } : {}),
		sessionId: transcript?.id ?? "",
		userMessages: counts?.user ?? 0,
		assistantMessages: counts?.assistant ?? 0,
		toolCalls: counts?.toolCalls ?? 0,
		toolResults: counts?.toolResults ?? 0,
		totalMessages: transcript?.messages.length ?? 0,
		tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
		cost: 0,
	};
}
