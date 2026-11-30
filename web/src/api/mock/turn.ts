/**
 * The demo's scripted answer: every prompt replays the same thinking block, bash tool
 * call and markdown answer as deltas, then closes the turn.
 *
 * The steps are data, and `ScriptedTurn` plays them back: step one fires after
 * `TURN_FIRST_DELAY_MS`, each following step adds `TURN_STEP_DELAY_MS`.
 */

import type { PiAssistantMessage, PiEvent, ToolCallView } from "../types.ts";
import { USAGE } from "./models.ts";

const TURN_FIRST_DELAY_MS = 260;
const TURN_STEP_DELAY_MS = 55;

/** What a scripted step needs from the transport that runs it. */
export interface TurnSink {
	emit: (event: PiEvent) => void;
	/** Appends the finished assistant message to the transcript. */
	append: (message: PiAssistantMessage) => void;
	/** The turn is over: the demo session is idle again. */
	settle: () => void;
}

/** The ordered events of one scripted turn. */
function scriptedPromptSteps(): Array<(sink: TurnSink) => void> {
	const thinkingText =
		"先读 bridge 的形状：一次 prompt 应该是 HTTP 202 就返回，正文全部走 SSE。工具输出按 toolCallId 归并，结束事件带 durationMs。";
	const tool = scriptedToolCall();
	const steps: Array<(sink: TurnSink) => void> = [];

	for (const piece of chunk(thinkingText, 6)) {
		steps.push((sink) => {
			sink.emit({
				type: "message_update",
				usage: USAGE,
				assistantMessageEvent: { type: "thinking_delta", contentIndex: 0, delta: piece },
			});
		});
	}
	steps.push((sink) => {
		sink.emit({
			type: "message_update",
			usage: USAGE,
			assistantMessageEvent: { type: "toolcall_start", contentIndex: 1, id: tool.id, toolName: tool.name },
		});
	});
	steps.push((sink) => {
		sink.emit({
			type: "tool_execution_start",
			toolCallId: tool.id,
			toolName: tool.name,
			args: { command: "ls && wc -l server/*.ts" },
		});
	});
	steps.push((sink) => {
		sink.emit({
			type: "tool_execution_update",
			toolCallId: tool.id,
			toolName: tool.name,
			partialResult: "bin\ndocs\nscripts\nserver\n  server/main.ts\n  server/routes.ts",
		});
	});
	steps.push((sink) => {
		sink.emit({
			type: "tool_execution_end",
			toolCallId: tool.id,
			toolName: tool.name,
			result: {
				content: [
					{
						type: "text",
						text: "bin\ndocs\nscripts\nserver\n  server/main.ts\n  server/routes.ts\n  server/sessions.ts\n  server/session-pool.ts\n  3182 total",
					},
				],
			} as unknown,
			isError: false,
			durationMs: 412,
		});
	});

	const answer = [
		"> 演示脚本的固定回答：这是一段内置示例，不来自任何模型，也不看你的提问。",
		"",
		"桥接层只需要三件事：",
		"",
		"1. `prompt` 立刻返回，别等模型跑完。",
		"2. SSE 只转发事件，前端按 `toolCallId` 归并工具卡。",
		"3. `agent_settled` 才是真正的结束点，`agent_end` 之后还可能有重试。",
		"",
		"```ts",
		"stream.write(`data: ${JSON.stringify(event)}\\n\\n`);",
		"```",
	].join("\n");
	for (const piece of chunk(answer, 10)) {
		steps.push((sink) => {
			sink.emit({
				type: "message_update",
				usage: USAGE,
				assistantMessageEvent: { type: "text_delta", contentIndex: 2, delta: piece },
			});
		});
	}
	steps.push((sink) => {
		const assistant: PiAssistantMessage = {
			role: "assistant",
			content: [
				{ type: "thinking", thinking: thinkingText },
				{ type: "toolCall", id: tool.id, name: tool.name, arguments: { command: "ls" } },
				{ type: "text", text: answer },
			],
			usage: USAGE,
			stopReason: "stop",
			timestamp: Date.now(),
		};
		sink.append(assistant);
		sink.emit({ type: "message_end", message: assistant });
		sink.emit({
			type: "turn_end",
			message: assistant,
			toolResults: [
				{
					role: "toolResult",
					toolCallId: tool.id,
					toolName: tool.name,
					content: [{ type: "text", text: "3182 total" }],
					isError: false,
					timestamp: Date.now(),
				},
			],
		});
		sink.emit({ type: "agent_end", messages: [], willRetry: false });
		sink.settle();
		sink.emit({ type: "agent_settled", aborted: false });
	});

	return steps;
}

function scriptedToolCall(): ToolCallView {
	return {
		id: "call_demo_bash_2",
		name: "bash",
		summary: "ls && wc -l server/*.ts",
		argumentsText: "",
		output: "",
		status: "preparing",
	};
}

function chunk(text: string, size: number): string[] {
	const pieces: string[] = [];
	for (let index = 0; index < text.length; index += size) {
		pieces.push(text.slice(index, index + size));
	}
	return pieces;
}

/** Plays one scripted turn back and owns the timers of the steps still pending. */
export class ScriptedTurn {
	private readonly timers = new Set<number>();
	private readonly sink: TurnSink;

	constructor(sink: TurnSink) {
		this.sink = sink;
	}

	start(): void {
		let delay = TURN_FIRST_DELAY_MS;
		for (const step of scriptedPromptSteps()) {
			const timer = window.setTimeout(() => {
				this.timers.delete(timer);
				step(this.sink);
			}, delay);
			this.timers.add(timer);
			delay += TURN_STEP_DELAY_MS;
		}
	}

	stop(): void {
		for (const timer of this.timers) window.clearTimeout(timer);
		this.timers.clear();
	}
}
