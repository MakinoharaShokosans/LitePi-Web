/**
 * Pure conversions between pi's wire shapes and the console's view model.
 *
 * Pi streams messages and tool executions; the console groups them into turns
 * so every prompt gets a numbered block with its own tool cards, mirroring the
 * agent loop (user message, assistant response, tools, assistant response...).
 */

import type {
	CompactionRecord,
	ContentBlock,
	PiMessage,
	PiToolResultMessage,
	ImageAttachment,
	TimelineEntry,
	ToolArgumentView,
	ToolCallBlock,
	ToolCallView,
	Turn,
} from "../../api/types.ts";
import { toolArgumentView, toolPaths } from "./tool-view.ts";

export function textFromContent(content: string | ContentBlock[] | undefined): string {
	if (content === undefined) return "";
	if (typeof content === "string") return content;
	return content
		.map((block) => (block.type === "text" ? block.text : ""))
		.filter((text) => text.length > 0)
		.join("\n");
}

export function promptImages(message: PiMessage): ImageAttachment[] {
	const content = "content" in message ? message.content : undefined;
	if (!Array.isArray(content)) return [];
	return content.flatMap((block, index) =>
		block.type === "image" && typeof block.data === "string"
			? [{ data: block.data, mimeType: block.mimeType ?? "image/png", name: `图片 ${index + 1}` }]
			: [],
	);
}

/** User-visible text of a prompt; image blocks are painted separately from their data. */
export function promptText(message: PiMessage): string {
	const content = "content" in message ? message.content : undefined;
	const text = textFromContent(content);
	if (text.trim().length > 0) return text;
	const images = promptImages(message).length;
	return images === 0 ? "" : `[${images} 张图片]`;
}

/** One line that tells the operator what the tool call is doing. */
/** Longest summary the row shows before it ellipses; the card's body has the rest. */
const SUMMARY_LIMIT = 120;

/**
 * The words for a call whose arguments have a structured view.
 *
 * Without this the row is JSON: a `subagent` call would read `{"agent": "reviewer", "task":
 * "只读审查…"}` where `reviewer · 审查侧栏` is the whole story, and a folded card shows nothing
 * but its summary line.
 */
export function summaryOfView(view: ToolArgumentView): string | undefined {
	if (view.kind === "subagent") return view.label === undefined ? view.agent : `${view.agent} · ${view.label}`;
	if (view.kind === "search") return view.queries.join(" · ");
	if (view.kind === "diagnostics") {
		const parts = [view.source, view.scope, view.mode];
		if (view.paths.length > 0) parts.push(`${view.paths.length} 个目标`);
		return parts.filter((part): part is string => part !== undefined).join(" · ");
	}
	return undefined;
}

export function toolSummary(args: unknown): string {
	if (typeof args === "object" && args !== null) {
		const record = args as Record<string, unknown>;
		for (const key of ["command", "filePath", "path", "pattern", "query", "url"]) {
			const value = record[key];
			if (typeof value === "string" && value.length > 0) {
				return clip(value);
			}
		}
	}
	return clip(safeJson(args));
}

function clip(value: string): string {
	return value.length > SUMMARY_LIMIT ? `${value.slice(0, SUMMARY_LIMIT)}...` : value;
}

function safeJson(value: unknown): string {
	try {
		return JSON.stringify(value, null, 2) ?? String(value);
	} catch {
		return String(value);
	}
}

/** Tool output travels as `{ content: [...] }`; accept plain strings too. */
export function toolOutputText(result: unknown): string {
	if (typeof result === "string") return result;
	if (typeof result === "object" && result !== null) {
		const content = (result as { content?: unknown }).content;
		if (Array.isArray(content)) return textFromContent(content as ContentBlock[]);
	}
	return "";
}

/** One call as the transcript renders it: summary, JSON, and the structured view. */
export function toolEntry(
	id: string,
	name: string,
	args: unknown,
	status: ToolCallView["status"],
): ToolCallView {
	const view = toolArgumentView(name, args);
	const paths = toolPaths(name, args);
	return {
		id,
		name,
		summary: view === undefined ? toolSummary(args) : (summaryOfView(view) ?? toolSummary(args)),
		argumentsText: safeJson(args),
		output: "",
		status,
		...(view === undefined ? {} : { view }),
		...(paths.length === 0 ? {} : { paths }),
	};
}

function toolEntryFromCall(call: ToolCallBlock, status: ToolCallView["status"]): ToolCallView {
	return toolEntry(call.id, call.name, call.arguments, status);
}

/**
 * Rebuild numbered turns from the session's message history (bootstrap path).
 *
 * `turnOffset` is how many user messages the session holds before these, so a page painted
 * mid-conversation numbers its first turn `#27` instead of `#1`. `pageOffset` is where this page
 * starts in the file, which is what puts a fold back where it happened: a seam carries the
 * message index it sits before, and that index only means something next to the page's own.
 */
export function turnsFromMessages(
	messages: PiMessage[],
	compactions: CompactionRecord[] = [],
	turnOffset = 0,
	pageOffset = 0,
): Turn[] {
	const turns: Turn[] = [];
	const tools = new Map<string, ToolCallView>();
	/** Seams still to be placed, oldest first. */
	const seams = [...compactions].sort((left, right) => left.offset - right.offset);
	/** Folds that happened before this page's first message: they belong above the page. */
	const leading: TimelineEntry[] = [];
	let nextSeam = 0;
	let current: Turn | null = null;
	/**
	 * How many user messages of *this page* have opened a turn.
	 *
	 * A turn number counts user messages, so it cannot be read off `turns.length`: a page that
	 * begins in the middle of a turn opens one synthetic turn before reaching any user message,
	 * and counting that one made the page start at `#78` when the turn it continues is `#77` —
	 * the same `#3` twice in a row once the older page was prepended, and one turn drawn as two.
	 */
	let usersSeen = 0;

	/**
	 * The seam for one fold, as the transcript draws it.
	 *
	 * A fold is a session entry, not a message: pi replaced earlier turns with a summary. Drawn
	 * where it happened — inside the turn whose work it interrupted — the conversation keeps its
	 * shape; drawn at the end of the turn, or hoisted above the page with the others, it says
	 * "something was folded, somewhere" and hides which part of the work it swallowed.
	 */
	const seamEntry = (seam: CompactionRecord): TimelineEntry => ({
		id: `compaction_${seam.at}`,
		kind: "compaction",
		reason: "history",
		state: "done",
		...(seam.tokensBefore !== undefined ? { tokensBefore: seam.tokensBefore } : {}),
		...(seam.tokensAfter !== undefined ? { tokensAfter: seam.tokensAfter } : {}),
		summary: seam.summary,
	});

	/** Places every seam that sits before message `index` of this page. */
	const placeSeamsBefore = (index: number): void => {
		while (nextSeam < seams.length && (seams[nextSeam] as CompactionRecord).offset - pageOffset <= index) {
			const seam = seams[nextSeam] as CompactionRecord;
			nextSeam += 1;
			const entry = seamEntry(seam);
			if (current === null) leading.push(entry);
			else current.entries.push(entry);
		}
	};

	const openTurn = (
		userPrompt: string,
		startedAt?: number,
		fromUser = false,
		offset?: number,
		promptImages: import("../../api/types.ts").ImageAttachment[] = [],
	): Turn => {
		if (fromUser) usersSeen += 1;
		const index = Math.max(turnOffset + usersSeen, 1);
		const turn: Turn = {
			id: `turn_${index}`,
			index,
			userPrompt,
			...(promptImages.length > 0 ? { promptImages } : {}),
			entries: [],
			status: "streaming",
			elapsedMs: 0,
			startedAt: startedAt ?? Date.now(),
			...(offset !== undefined ? { offset } : {}),
		};
		turns.push(turn);
		current = turn;
		return turn;
	};

	for (const [index, message] of messages.entries()) {
		placeSeamsBefore(index);
		if (message.role === "user") {
			const prompt = promptText(message);
			// A user message with nothing said and nothing attached asks nothing: it is pi's own
			// bookkeeping, and opening a turn for it drew an empty question above the work.
			if (prompt.length === 0) continue;
			openTurn(prompt, message.timestamp, true, pageOffset + index, promptImages(message));
			continue;
		}

		if (message.role === "bashExecution") {
			const turn = current ?? openTurn("", undefined, false, pageOffset + index);
			turn.entries.push({
				id: `${turn.id}_bash_${turn.entries.length}`,
				kind: "bash",
				command: message.command,
				output: message.output,
				...(message.exitCode !== undefined ? { exitCode: message.exitCode } : {}),
				...(message.cancelled ? { cancelled: true } : {}),
			});
			continue;
		}

		if (message.role === "toolResult") {
			applyToolResult(tools, message);
			continue;
		}

		if (message.role === "assistant") {
			const turn = current ?? openTurn("", undefined, false, pageOffset + index);
			turn.model = message.model;
			for (const block of message.content) {
				if (block.type === "thinking") {
					if (block.redacted || block.thinking.length === 0) continue;
					turn.entries.push({
						id: `${turn.id}_thinking_${turn.entries.length}`,
						kind: "thinking",
						text: block.thinking,
					});
				} else if (block.type === "text") {
					if (block.text.trim().length === 0) continue;
					turn.entries.push({
						id: `${turn.id}_text_${turn.entries.length}`,
						kind: "markdown",
						text: block.text,
					});
				} else if (block.type === "toolCall") {
					const tool = toolEntryFromCall(block, "ok");
					tools.set(block.id, tool);
					turn.entries.push({ id: `${turn.id}_tool_${block.id}`, kind: "tool", tool });
				}
			}
			continue;
		}
	}

	// Anything left is a fold after this page's last message, or a page with no messages at all.
	placeSeamsBefore(Number.POSITIVE_INFINITY);
	for (const turn of turns) {
		turn.status = "done";
	}
	if (leading.length === 0) return turns;
	// The folds belong above the conversation, not inside its first turn: a turn block would
	// print `#1 · 完成` over a prompt the fold came before. This block has no prompt and holds
	// only seams, so the stream draws it as a banner and the numbering stays with real turns.
	const seamTurn: Turn = {
		id: "turn_compaction",
		// Invariant 9: the marker sits at the page's offset, which is the position it marks. The
		// first turn's number put it *above* a turn carrying the same number, and a page whose
		// messages are all tool results drew `#1` over a conversation that started at #24.
		index: turnOffset,
		userPrompt: "",
		entries: leading,
		status: "done",
		elapsedMs: 0,
		startedAt: seams[0]?.at ?? 0,
		offset: pageOffset,
	};
	return [seamTurn, ...turns];
}

/** Tool results arrive after the assistant message that requested them. */
export function applyToolResult(tools: Map<string, ToolCallView>, message: PiToolResultMessage): void {
	const tool = tools.get(message.toolCallId);
	if (!tool) return;
	tool.output = textFromContent(message.content);
	tool.status = message.isError ? "error" : "ok";
}
