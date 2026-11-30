/**
 * The demo's starting transcript and everything derived from it: the session list, the
 * state the header shows, and the stats the footer renders.
 */

import { MODEL, USAGE } from "./models.ts";
import type {
	MessagePage,
	ModelChoice,
	PiAssistantMessage,
	PiMessage,
	ProjectSessions,
	QueueMode,
	SessionState,
	SessionStats,
	ThinkingLevel,
} from "../types.ts";

/** The exchange the console opens on: enough rows for the stream to scroll. */
export function history(): PiMessage[] {
	return [
		{
			role: "user",
			content: "把 pi 的 RPC 客户端接一个 Web 控制台，先跑通会话与工具流。",
			timestamp: Date.now() - 1000 * 60 * 42,
		},
		{
			role: "assistant",
			content: [
				{ type: "thinking", thinking: "先确认 RPC 记录族：命令走 stdin，事件走 stdout，扩展 UI 双向。" },
				{
					type: "text",
					text: "RPC 模式已经暴露了 `get_state`、`get_session_stats` 和完整的事件流。我先检查一下 CLI 入口是否可以直接用源码启动。",
				},
				{
					type: "toolCall",
					id: "call_demo_bash_1",
					name: "bash",
					arguments: { command: "node --version && git rev-parse --show-toplevel" },
				},
			],
			usage: USAGE,
			timestamp: Date.now() - 1000 * 60 * 41,
		},
		{
			role: "toolResult",
			toolCallId: "call_demo_bash_1",
			toolName: "bash",
			content: [{ type: "text", text: "v24.19.0\n/home/dev/repo" }],
			isError: false,
			timestamp: Date.now() - 1000 * 60 * 41,
		},
		{
			role: "assistant",
			content: [
				{
					type: "text",
					text: [
						"入口可以走源码：`node --import .../source-resolver.ts packages/coding-agent/src/cli.ts --mode rpc`。",
						"",
						"| 通道 | 用途 |",
						"| --- | --- |",
						"| `stdin` | 命令（prompt / abort / set_model） |",
						"| `stdout` | `response` + 会话事件 |",
						"",
						"接下来只差一层 HTTP/SSE 桥。",
					].join("\n"),
				},
			],
			usage: USAGE,
			timestamp: Date.now() - 1000 * 60 * 40,
		},
	];
}

/** Three session files: two in the demo project, one in the other project. */
export function sessionPaths(): string[] {
	return [
		"/home/dev/.pi/agent/sessions/--home-dev-litepi--/2026-11-17T09-12-00_3f9c1a2b.jsonl",
		"/home/dev/.pi/agent/sessions/--home-dev-litepi--/2026-11-16T18-40-11_77ab90cd.jsonl",
		"/home/dev/.pi/agent/sessions/--home-dev-chord--/2026-11-15T11-02-47_1de4f0aa.jsonl",
	];
}

/** The project list the sidebar renders, built from the live transcript. */
export function projects(messages: PiMessage[]): ProjectSessions[] {
	const [first, second, third] = sessionPaths();
	return [
		{
			cwd: "/home/dev/litepi-web",
			name: "litepi-web",
			exists: true,
			sessions: [
				{
					path: first ?? "",
					id: "3f9c1a2b",
					cwd: "/home/dev/litepi-web",
					name: "Web 控制台接入",
					preview: "把 pi 的 RPC 客户端接一个 Web 控制台",
					messageCount: messages.length,
					updatedAt: new Date().toISOString(),
				},
				{
					path: second ?? "",
					id: "77ab90cd",
					cwd: "/home/dev/litepi-web",
					preview: "修一下 thinking 级别切换的持久化",
					messageCount: 14,
					updatedAt: new Date(Date.now() - 1000 * 60 * 60 * 14).toISOString(),
				},
			],
		},
		{
			cwd: "/home/dev/chord",
			name: "chord",
			exists: true,
			sessions: [
				{
					path: third ?? "",
					id: "1de4f0aa",
					cwd: "/home/dev/chord",
					name: "Reload 评审",
					preview: "review 一下 host.reload 的 old-work 边界",
					messageCount: 38,
					updatedAt: new Date(Date.now() - 1000 * 60 * 60 * 52).toISOString(),
				},
			],
		},
	];
}

/** The footer's token and cost totals, summed over the transcript's assistant turns. */
export function statsFor(messages: PiMessage[]): SessionStats {
	const assistant = messages.filter((m): m is PiAssistantMessage => m.role === "assistant");
	const toolResults = messages.filter((m) => m.role === "toolResult");
	const tokens = assistant.reduce(
		(acc, message) => {
			const usage = message.usage;
			if (!usage) return acc;
			return {
				input: acc.input + usage.input,
				output: acc.output + usage.output,
				cacheRead: acc.cacheRead + usage.cacheRead,
				cacheWrite: acc.cacheWrite + usage.cacheWrite,
				total: acc.total + usage.totalTokens,
			};
		},
		{ input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
	);
	const cost = assistant.reduce((acc, message) => acc + (message.usage?.cost.total ?? 0), 0);
	const contextTokens = Math.round(tokens.total * 0.42);
	return {
		sessionId: "3f9c1a2b",
		sessionFile: sessionPaths()[0],
		userMessages: messages.filter((m) => m.role === "user").length,
		assistantMessages: assistant.length,
		toolCalls: assistant.reduce(
			(acc, message) => acc + message.content.filter((block) => block.type === "toolCall").length,
			0,
		),
		toolResults: toolResults.length,
		totalMessages: messages.length,
		tokens,
		cost,
		contextUsage: {
			tokens: contextTokens,
			contextWindow: MODEL.contextWindow,
			percent: Math.round((contextTokens / MODEL.contextWindow) * 100),
		},
	};
}

/** The project list with one session renamed. */
export function renamedSession(list: ProjectSessions[], path: string, name: string): ProjectSessions[] {
	return list.map((project) => ({
		...project,
		sessions: project.sessions.map((session) => (session.path === path ? { ...session, name } : session)),
	}));
}

/** The project list with one session removed. */
export function withoutSession(list: ProjectSessions[], path: string): ProjectSessions[] {
	return list.map((project) => ({
		...project,
		sessions: project.sessions.filter((session) => session.path !== path),
	}));
}

/** Everything `bootstrap` and `liveState` report about the one session the demo has. */
export interface DemoSession {
	sessionFile: string | null;
	sessionName: string;
	model: ModelChoice;
	thinkingLevel: ThinkingLevel;
	isStreaming: boolean;
	autoCompaction: boolean;
	autoRetry: boolean;
	steeringMode: QueueMode;
	followUpMode: QueueMode;
	messageCount: number;
}

export function sessionState(session: DemoSession): SessionState {
	return {
		sessionId: "3f9c1a2b",
		sessionFile: session.sessionFile ?? sessionPaths()[0],
		sessionName: session.sessionName,
		model: session.model,
		thinkingLevel: session.thinkingLevel,
		isStreaming: session.isStreaming,
		isCompacting: false,
		autoCompactionEnabled: session.autoCompaction,
		autoRetryEnabled: session.autoRetry,
		steeringMode: session.steeringMode,
		followUpMode: session.followUpMode,
		messageCount: session.messageCount,
		pendingMessageCount: 0,
	};
}

/** The demo transcript is short enough to arrive in one page, so later pages are empty. */
export function emptyMessagePage(): MessagePage {
	return { messages: [], compactions: [], hasMore: false, oldestOffset: 0, turnOffset: 0 };
}
