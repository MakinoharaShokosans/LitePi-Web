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

/**
 * The exchange the console opens on: six turns of an engineering arc — the RPC client, the
 * SSE bridge, the folded tool cards, the settings rail, the compaction seam, and the fold of
 * the conversation itself. Six rather than four because a conversation only folds past four
 * turns: a shorter demo could not show the feature it is a demo of.
 */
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
		{
			role: "user",
			content: "事件怎么到浏览器？prompt 不能等模型跑完再返回。",
			timestamp: Date.now() - 1000 * 60 * 38,
		},
		{
			role: "assistant",
			content: [
				{
					type: "toolCall",
					id: "call_demo_read_1",
					name: "read",
					arguments: { path: "server/main.ts" },
				},
			],
			usage: USAGE,
			timestamp: Date.now() - 1000 * 60 * 37,
		},
		{
			role: "toolResult",
			toolCallId: "call_demo_read_1",
			toolName: "read",
			content: [
				{
					type: "text",
					text: [
						"function streamEvents(request, response): void {",
						"\tresponse.writeHead(200, {",
						'\t\t"Content-Type": "text/event-stream; charset=utf-8",',
						'\t\t"Cache-Control": "no-cache, no-transform",',
						"\t});",
						"\tresponse.flushHeaders();",
						"\tconst heartbeat = setInterval(() => response.write(\": ping\\n\\n\"), 15_000);",
						"}",
					].join("\n"),
				},
			],
			isError: false,
			timestamp: Date.now() - 1000 * 60 * 36,
		},
		{
			role: "assistant",
			content: [
				{
					type: "text",
					text: [
						"`prompt` 立刻回 202，正文全部走 `text/event-stream`，一条流只服务一个标签页。",
						"",
						"- 帧按到达顺序写：`data: {…}` 加一个空行，前端按 `toolCallId` 归并工具卡。",
						"- 每 15 秒一行 `: ping`，否则空闲连接会被代理掐掉。",
						"- 帧里带 workspace 和 session，两个标签页各看各的会话，不会串。",
						"",
						"结束点看 `agent_settled`，不是 `agent_end`。",
					].join("\n"),
				},
			],
			usage: USAGE,
			timestamp: Date.now() - 1000 * 60 * 35,
		},
		{
			role: "user",
			content: "工具一多，一屏全是卡片，回答被埋在下面。",
			timestamp: Date.now() - 1000 * 60 * 32,
		},
		{
			role: "assistant",
			content: [
				{
					type: "toolCall",
					id: "call_demo_bash_2",
					name: "bash",
					arguments: { command: "wc -l web/src/features/stream/*.tsx | sort -n | tail -4" },
				},
			],
			usage: USAGE,
			timestamp: Date.now() - 1000 * 60 * 31,
		},
		{
			role: "toolResult",
			toolCallId: "call_demo_bash_2",
			toolName: "bash",
			content: [
				{
					type: "text",
					text: [
						"  241 web/src/features/stream/EngineeringComposer.tsx",
						"  247 web/src/features/stream/ToolCallCard.tsx",
						"  248 web/src/features/stream/InferenceStream.tsx",
						" 2501 total",
					].join("\n"),
				},
			],
			isError: false,
			timestamp: Date.now() - 1000 * 60 * 30,
		},
		{
			role: "assistant",
			content: [
				{
					type: "text",
					text: [
						"连续的只读调用合成一行：读了几次、执行了几次，点开还原成一张张卡。",
						"",
						"- 只合只读：`read`、`grep`、`find`、`ls`，十次读文件不该占十张卡。",
						"- 结果永远不折：文本、报错、压缩缝是这一步跑完的东西，折起来就是把结论藏了。",
						"- 一串工作长了才折，最新的五步留着——那是正在跑的部分。",
					].join("\n"),
				},
			],
			usage: USAGE,
			timestamp: Date.now() - 1000 * 60 * 29,
		},
		{
			role: "user",
			content: "设置那块别做成一个大表单：每组设置生效的时机不一样。",
			timestamp: Date.now() - 1000 * 60 * 25,
		},
		{
			role: "assistant",
			content: [
				{
					type: "thinking",
					thinking:
						"会话改的是活着的进程，外观只在这个浏览器里，Skills 和 MCP 读的是 pi 启动时读的文件。三件事混在一张表单里，保存按钮就只能含糊。",
				},
				{
					type: "text",
					text: [
						"设置按主题分栏，一栏只回答一个问题，代价写在栏上。",
						"",
						"| 栏 | 保存之后发生什么 |",
						"| --- | --- |",
						"| `会话` | 立刻作用在跑着的进程上 |",
						"| `Skills` / `MCP` | 读 `SKILL.md`、`mcp.json`，下次启动才生效 |",
						"| `外观` | 只改这个浏览器 |",
						"",
						"所以没有一个全局保存按钮：一个 Save 要对三类东西各撒一次谎。",
					].join("\n"),
				},
			],
			usage: USAGE,
			timestamp: Date.now() - 1000 * 60 * 24,
		},
		{
			role: "user",
			content: "压缩把前面的轮次折掉以后，读的人怎么知道从哪断的？",
			timestamp: Date.now() - 1000 * 60 * 19,
		},
		{
			role: "assistant",
			content: [
				{
					type: "toolCall",
					id: "call_demo_read_2",
					name: "read",
					arguments: { path: "web/src/state/wire.ts" },
				},
			],
			usage: USAGE,
			timestamp: Date.now() - 1000 * 60 * 18,
		},
		{
			role: "toolResult",
			toolCallId: "call_demo_read_2",
			toolName: "read",
			content: [
				{
					type: "text",
					text: [
						"export function withCompactions(turns: Turn[], compactions: CompactionRecord[]): Turn[] {",
						"\tif (compactions.length === 0) return turns;",
						"\t/** Folds that happened before the first turn this page holds, oldest first. */",
						"\tconst leading: TimelineEntry[] = [];",
					].join("\n"),
				},
			],
			isError: false,
			timestamp: Date.now() - 1000 * 60 * 17,
		},
		{
			role: "assistant",
			content: [
				{
					type: "text",
					text: [
						"缝画在它之前最后写入的那一轮上：压缩是会话里的一条记录，不是一条消息。",
						"",
						"- 只回放活下来的消息，会话就会悄悄少了开头，所以每条缝都要回到原位。",
						"- 比这一页第一轮还早的缝放最上面：那是这一页没有的历史。",
						"- 连续几次压缩算一条缝，写明 tokens 前后，摘要点开才有。",
					].join("\n"),
				},
			],
			usage: USAGE,
			timestamp: Date.now() - 1000 * 60 * 16,
		},
		{
			role: "user",
			content: "那这一段对话本身呢？翻到最上面还是从第一问开始。",
			timestamp: Date.now() - 1000 * 60 * 5,
		},
		{
			role: "assistant",
			content: [
				{
					type: "thinking",
					thinking:
						"折叠的尺度是轮，不是消息：读的人在读最新的几轮，再往上是查证。折一轮省不了一屏，所以四轮以内不动手。",
				},
				{
					type: "text",
					text: [
						"对话长了按轮收：最新的三轮原样留着——那是正在读的部分。",
						"",
						"- 更早的几轮收拢成一张卡，卡上写 `以上 3 轮已收拢`，后面是它占的范围，比如 `#1–#3`。",
						"- 点开就在原地展开，卡不挪位置；收起也还在原处，读的人知道自己刚在哪。",
						"- 折一轮省不了一屏、多一次点击，所以四轮以内不折。",
						"",
						"这一页是六个轮次：一张卡收着前三轮，下面三轮原样。",
					].join("\n"),
				},
			],
			usage: USAGE,
			timestamp: Date.now() - 1000 * 60 * 2,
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
