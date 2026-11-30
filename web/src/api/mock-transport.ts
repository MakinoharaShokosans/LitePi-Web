/**
 * In-browser demo transport: a scripted session so the console renders and
 * streams without a running bridge or model credentials.
 */

import type { ConsoleApi, PromptOptions } from "./client.ts";
import type {
	AuthState,
	BootstrapPayload,
	DiffPayload,
	ExtensionResponse,
	FileEntry,
	MessagePage,
	ModelChoice,
	PiAssistantMessage,
	PiEvent,
	PiMessage,
	PiUsage,
	PreflightReport,
	ProjectSessions,
	ProviderCatalogEntry,
	ProviderInput,
	ProviderProbe,
	ProjectConfigSnapshot,
	ProjectFileView,
	ProviderSnapshot,
	ProviderView,
	QueueMode,
	SettingField,
	FsListing,
	SettingScope,
	SettingsSnapshot,
	SkillView,
	SessionState,
	SessionStats,
	ThinkingLevel,
	ToolCallView,
	WorkspaceInfo,
} from "./types.ts";

const MODEL: ModelChoice = {
	provider: "anthropic",
	id: "claude-sonnet-4-5",
	name: "Claude Sonnet 4.5",
	api: "anthropic-messages",
	contextWindow: 200000,
	reasoning: true,
};

const MODELS: ModelChoice[] = [
	MODEL,
	{
		provider: "openai",
		id: "gpt-5.2-codex",
		name: "GPT-5.2 Codex",
		api: "openai-responses",
		contextWindow: 400000,
		reasoning: true,
	},
	{
		provider: "google",
		id: "gemini-3-pro",
		name: "Gemini 3 Pro",
		api: "google-generative-ai",
		contextWindow: 1000000,
		reasoning: true,
	},
];

const THINKING_LEVELS: ThinkingLevel[] = ["off", "minimal", "low", "medium", "high"];

const USAGE: PiUsage = {
	input: 8420,
	output: 1260,
	cacheRead: 18400,
	cacheWrite: 2100,
	totalTokens: 30180,
	cost: { total: 0.084 },
};

function history(): PiMessage[] {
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

function sessionPaths(): string[] {
	return [
		"/home/dev/.pi/agent/sessions/--home-dev-litepi--/2026-11-17T09-12-00_3f9c1a2b.jsonl",
		"/home/dev/.pi/agent/sessions/--home-dev-litepi--/2026-11-16T18-40-11_77ab90cd.jsonl",
		"/home/dev/.pi/agent/sessions/--home-dev-chord--/2026-11-15T11-02-47_1de4f0aa.jsonl",
	];
}

function projects(messages: PiMessage[]): ProjectSessions[] {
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

function statsFor(messages: PiMessage[]): SessionStats {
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

/** The demo tree mirrors this repository, so the `@` menu and the file panel read as real. */
const DEMO_DIRS = [
	"bin",
	"docs",
	"scripts",
	"server",
	"shared",
	"test",
	"web",
	"web/src",
	"web/src/api",
	"web/src/features",
	"web/src/features/inspector",
	"web/src/features/stream",
	"web/src/state",
	"web/src/tokens",
];

const DEMO_TEXTS = [
	"CHANGELOG.md",
	"README.md",
	"package.json",
	"vite.config.ts",
	"bin/litepi-web",
	"docs/screenshot.png",
	"scripts/dev.mjs",
	"scripts/generate-provider-catalog.mjs",
	"server/auth.ts",
	"server/config.ts",
	"server/files.ts",
	"server/main.ts",
	"server/preflight.ts",
	"server/routes.ts",
	"server/session-pool.ts",
	"server/sessions.ts",
	"shared/types.ts",
	"test/files-panel.test.ts",
	"web/index.html",
	"web/src/App.tsx",
	"web/src/api/client.ts",
	"web/src/features/inspector/FilesPanel.tsx",
	"web/src/features/stream/EngineeringComposer.tsx",
	"web/src/state/console-store.tsx",
	"web/src/tokens/global.css",
];

const DEMO_FILES: FileEntry[] = [
	...DEMO_DIRS.map((path) => ({ path, isDir: true })),
	...DEMO_TEXTS.map((path) => ({ path, isDir: false })),
];

/**
 * The demo's own copy of a few settings fields. The real table lives in the bridge
 * (`server/settings.ts`, which the browser never bundles), so the demo ships a sample
 * instead of pretending to be authoritative.
 */
const DEMO_FIELDS: SettingField[] = [
	{ path: "defaultThinkingLevel", group: "model", label: "默认思考级别", kind: "enum", options: ["off", "low", "medium", "high"], default: "medium" },
	{ path: "hideThinkingBlock", group: "interaction", label: "隐藏思考块", hint: "对话里不显示思考内容。", kind: "boolean", default: false },
	{ path: "steeringMode", group: "interaction", label: "插话模式", kind: "enum", options: ["one-at-a-time", "all"], default: "one-at-a-time" },
	{ path: "compaction.reserveTokens", group: "compaction", label: "压缩预留 token", kind: "number", min: 0, default: 16384 },
	{ path: "retry.enabled", group: "network", label: "自动重试", hint: "临时故障自动重试。", kind: "boolean", default: true },
	{ path: "retry.maxRetries", group: "network", label: "最大重试次数", kind: "number", min: 0, max: 20, default: 3 },
	{ path: "defaultTools", group: "tools", label: "启动时的工具", kind: "string-list", default: ["read", "bash", "edit", "write"] },
];

const DEMO_PROJECT_FILES: ProjectFileView[] = [
	{ name: "settings.json", path: ".pi/settings.json", absolutePath: "/home/dev/litepi-web/.pi/settings.json", exists: true, bytes: 148, updatedAt: "2025-02-11T09:12:00.000Z", protected: true },
	{ name: "mcp.json", path: ".pi/mcp.json", absolutePath: "/home/dev/litepi-web/.pi/mcp.json", exists: false, protected: true },
	{ name: "SYSTEM.md", path: ".pi/SYSTEM.md", absolutePath: "/home/dev/litepi-web/.pi/SYSTEM.md", exists: true, bytes: 612, updatedAt: "2025-01-30T18:04:00.000Z", protected: true },
	{ name: "AGENTS.md", path: "AGENTS.md", absolutePath: "/home/dev/litepi-web/AGENTS.md", exists: true, bytes: 2048, updatedAt: "2025-02-10T07:41:00.000Z", protected: false },
];

export class MockClient implements ConsoleApi {
	readonly mode = "demo" as const;
	private readonly listeners = new Set<(event: PiEvent) => void>();
	private readonly timers = new Set<number>();
	private messages = history();
	private model = MODEL;
	private thinking: ThinkingLevel = "medium";
	private autoCompaction = true;
	private autoRetry = true;
	private steeringMode: QueueMode = "one-at-a-time";
	private followUpMode: QueueMode = "one-at-a-time";
	/** What the demo's settings dialog has saved so far. */
	private demoSettings: Record<string, unknown> = {};
	private running = false;
	private sessionName = "Web 控制台接入";
	private cwd = "/home/dev/litepi-web";
	private session: string | null = null;
	private openWorkspaces: WorkspaceInfo[] = [
		{ cwd: "/home/dev/litepi-web", name: "litepi-web", busy: false, running: true, sessions: [] },
		{ cwd: "/home/dev/chord", name: "chord", busy: false, running: false, sessions: [] },
	];

	setWorkspace(cwd: string | null): void {
		if (cwd !== null) this.cwd = cwd;
	}

	/** The demo keeps one transcript; picking a session only renames the view. */
	setSession(sessionFile: string | null): void {
		if (sessionFile === this.session) return;
		this.session = sessionFile;
		this.stopTimers();
		this.running = false;
		this.sessionName = sessionFile?.includes("77ab90cd") ? "thinking 级别持久化" : "Web 控制台接入";
	}

	workspaces(): Promise<WorkspaceInfo[]> {
		return Promise.resolve(this.openWorkspaces);
	}

	openWorkspace(path: string): Promise<BootstrapPayload> {
		const name = path.split("/").filter(Boolean).at(-1) ?? path;
		this.openWorkspaces = [
			...this.openWorkspaces.filter((workspace) => workspace.cwd !== path),
			{ cwd: path, name, busy: false, running: true, sessions: [] },
		];
		this.cwd = path;
		return this.bootstrap();
	}

	closeWorkspace(cwd: string): Promise<WorkspaceInfo[]> {
		this.openWorkspaces = this.openWorkspaces.map((workspace) =>
			workspace.cwd === cwd ? { ...workspace, running: false, busy: false } : workspace,
		);
		return Promise.resolve(this.openWorkspaces);
	}

	forgetWorkspace(cwd: string): Promise<WorkspaceInfo[]> {
		this.openWorkspaces = this.openWorkspaces.filter((workspace) => workspace.cwd !== cwd);
		return Promise.resolve(this.openWorkspaces);
	}

	/** The demo never asks for a password: there is no bridge to protect. */
	auth(): Promise<AuthState> {
		return Promise.resolve({ required: false, authenticated: true });
	}

	login(_password: string): Promise<void> {
		return Promise.resolve();
	}

	logout(): Promise<void> {
		return Promise.resolve();
	}

	registerWorkspace(path: string): Promise<WorkspaceInfo[]> {
		const name = path.split("/").filter(Boolean).at(-1) ?? path;
		this.openWorkspaces = [
			...this.openWorkspaces.filter((workspace) => workspace.cwd !== path),
			{ cwd: path, name, busy: false, running: false, sessions: [] },
		];
		return Promise.resolve(this.openWorkspaces);
	}

	deleteWorkspace(cwd: string): Promise<{ workspaces: WorkspaceInfo[]; projects: ProjectSessions[] }> {
		this.openWorkspaces = this.openWorkspaces.filter((workspace) => workspace.cwd !== cwd);
		const remaining = projects(this.messages).filter((project) => project.cwd !== cwd);
		return Promise.resolve({ workspaces: this.openWorkspaces, projects: remaining });
	}

	openSession(cwd: string, path: string): Promise<BootstrapPayload> {
		this.cwd = cwd;
		this.session = path;
		return this.bootstrap();
	}

	stopAll(): Promise<WorkspaceInfo[]> {
		this.openWorkspaces = this.openWorkspaces.map((workspace) => ({ ...workspace, running: false, busy: false, sessions: [] }));
		this.stopTimers();
		this.running = false;
		return Promise.resolve(this.openWorkspaces);
	}

	messagePage(_before: number, _limit: number): Promise<MessagePage> {
		// The demo transcript is short enough to arrive in one page.
		return Promise.resolve({ messages: [], compactions: [], hasMore: false, oldestOffset: 0, turnOffset: 0 });
	}

	/** The demo has no bridge to check: one info line says so and nothing is listed. */
	preflight(_refresh?: boolean): Promise<PreflightReport> {
		return Promise.resolve({
			ok: true,
			ranAt: new Date().toISOString(),
			durationMs: 0,
			checks: [{ id: "demo", level: "info", title: "演示通道", detail: "未连接 bridge，启动检查不可用" }],
			changes: [],
			unmounted: [],
		});
	}

	diff(paths: string[]): Promise<DiffPayload> {
		return Promise.resolve({
			git: true,
			files: paths.map((path) => ({
				path,
				diff: `--- a/${path}\n+++ b/${path}\n@@ -1,2 +1,3 @@\n const before = 1;\n+const added = 2;\n const after = 3;\n`,
				insertions: 1,
				deletions: 0,
				revertable: true,
			})),
		});
	}

	revert(_paths: string[]): Promise<void> {
		return Promise.resolve();
	}

	files(): Promise<{ files: FileEntry[]; truncated: boolean }> {
		return Promise.resolve({ files: DEMO_FILES, truncated: false });
	}

	bootstrap(): Promise<BootstrapPayload> {
		const projectsList = projects(this.messages);
		return Promise.resolve({
			project: { cwd: this.cwd, name: this.cwd.split("/").filter(Boolean).at(-1) ?? this.cwd },
			workspaces: this.openWorkspaces,
			projects: projectsList,
			process: "running",
			state: {
				sessionId: "3f9c1a2b",
				sessionFile: this.session ?? sessionPaths()[0],
				sessionName: this.sessionName,
				model: this.model,
				thinkingLevel: this.thinking,
				isStreaming: this.running,
				isCompacting: false,
				autoCompactionEnabled: this.autoCompaction,
				autoRetryEnabled: this.autoRetry,
				steeringMode: this.steeringMode,
				followUpMode: this.followUpMode,
				messageCount: this.messages.length,
				pendingMessageCount: 0,
			},
			models: MODELS,
			thinkingLevels: THINKING_LEVELS,
			commands: [
				{ name: "compact", description: "压缩当前会话上下文", source: "prompt" },
				{ name: "review", description: "审查未提交的改动", source: "prompt" },
				{ name: "web-console", description: "Web 控制台接入约定", source: "skill" },
			],
			stats: statsFor(this.messages),
			messages: this.messages,
			compactions: [],
		});
	}

	sessions(): Promise<ProjectSessions[]> {
		return Promise.resolve(projects(this.messages));
	}

	setModel(_provider: string, id: string): Promise<ModelChoice> {
		this.model = MODELS.find((model) => model.id === id) ?? MODEL;
		return Promise.resolve(this.model);
	}

	setThinking(level: ThinkingLevel): Promise<void> {
		this.thinking = level;
		return Promise.resolve();
	}

	compact(): Promise<void> {
		return Promise.resolve();
	}

	/** The demo transport keeps the switches so the dialog can be exercised offline. */
	setAutoCompaction(enabled: boolean): Promise<void> {
		this.autoCompaction = enabled;
		return Promise.resolve();
	}

	setAutoRetry(enabled: boolean): Promise<void> {
		this.autoRetry = enabled;
		return Promise.resolve();
	}

	abortRetry(): Promise<void> {
		return Promise.resolve();
	}

	setSteeringMode(mode: QueueMode): Promise<void> {
		this.steeringMode = mode;
		return Promise.resolve();
	}

	setFollowUpMode(mode: QueueMode): Promise<void> {
		this.followUpMode = mode;
		return Promise.resolve();
	}

	newSession(): Promise<BootstrapPayload> {
		this.stopTimers();
		this.messages = [];
		this.running = false;
		return this.bootstrap();
	}

	/** The demo has one conversation, so a fork can only report that it is not available. */
	async forkSession(_offset: number): Promise<BootstrapPayload> {
		throw new Error("演示模式不能分叉会话");
	}

	renameSession(path: string, name: string): Promise<ProjectSessions[]> {
		if (path === sessionPaths()[0]) this.sessionName = name;
		const list = projects(this.messages);
		for (const project of list) {
			for (const session of project.sessions) {
				if (session.path === path) session.name = name;
			}
		}
		return Promise.resolve(list);
	}

	/** The demo has no processes; stopping one only clears its busy marks. */
	stopSession(_path: string): Promise<WorkspaceInfo[]> {
		this.openWorkspaces = this.openWorkspaces.map((workspace) => ({ ...workspace, busy: false }));
		return Promise.resolve(this.openWorkspaces);
	}

	deleteSession(path: string): Promise<ProjectSessions[]> {
		return Promise.resolve(
			projects(this.messages).map((project) => ({
				...project,
				sessions: project.sessions.filter((session) => session.path !== path),
			})),
		);
	}

	respondExtension(_response: ExtensionResponse): Promise<void> {
		return Promise.resolve();
	}

	/** Demo providers are in-memory only; nothing is written to disk. */
	async settings(scope: SettingScope): Promise<SettingsSnapshot> {
		const values: Record<string, unknown> = {};
		for (const field of DEMO_FIELDS) values[field.path] = field.default;
		values.defaultThinkingLevel = this.thinking;
		return {
			scope,
			path: scope === "agent" ? "/home/dev/.pi/agent/settings.json" : "/home/dev/litepi-web/.pi/settings.json",
			exists: true,
			values: { ...values, ...this.demoSettings },
			unknownKeys: ["theme", "terminal"],
			problems: [],
			fields: DEMO_FIELDS,
			schemaUrl: "https://pi.dev/schemas/settings.schema.json",
		};
	}

	async saveSettings(scope: SettingScope, patch: Record<string, unknown>): Promise<SettingsSnapshot> {
		this.demoSettings = { ...this.demoSettings, ...patch };
		return this.settings(scope);
	}

	async projectConfig(): Promise<ProjectConfigSnapshot> {
		return {
			cwd: this.cwd,
			trust: "undecided",
			trustFile: "/home/dev/.pi/agent/trust.json",
			files: DEMO_PROJECT_FILES,
			agentFiles: [
				{ name: "SYSTEM.md", path: "SYSTEM.md", absolutePath: "/home/dev/.pi/agent/SYSTEM.md", exists: false, protected: false },
				{ name: "prompts", path: "prompts", absolutePath: "/home/dev/.pi/agent/prompts", exists: true, entries: 4, protected: false },
			],
			mcp: [
				{ name: "filesystem", source: "agent", transport: "stdio", command: "npx -y @modelcontextprotocol/server-filesystem .", loaded: true, problems: [] },
			],
			problems: ["这个目录没有被 pi 信任，.pi 里的设置、MCP、扩展开关都不会被加载"],
		};
	}

	async skills(): Promise<{ skills: SkillView[]; problems: string[] }> {
		return {
			skills: [
				{
					name: "blueprint-ui",
					description: "工程仪表风格：细线边框、等宽标签、图纸底纹。做界面时用。",
					path: "/home/dev/.pi/agent/skills/blueprint-ui/SKILL.md",
					source: "agent",
					protected: false,
					bytes: 1840,
					updatedAt: "2025-02-08T10:20:00.000Z",
					problems: [],
				},
				{
					name: "rpc-traces",
					description: "抓 pi 的 RPC 帧：把 stdin/stdout 记到文件再比对命令族。",
					path: "/home/dev/.pi/agent/skills/rpc-traces/SKILL.md",
					source: "agent",
					protected: false,
					bytes: 612,
					updatedAt: "2025-01-22T16:02:00.000Z",
					problems: [],
				},
				{
					name: "release-notes",
					description: "",
					path: "/home/dev/litepi-web/.pi/skills/release-notes/SKILL.md",
					source: "project",
					protected: true,
					bytes: 220,
					updatedAt: "2025-02-11T08:00:00.000Z",
					problems: ["没有 description：pi 不会加载它"],
				},
			],
			problems: [],
		};
	}

	/**
	 * A small fake tree: the picker is about navigating, and three levels show navigation
	 * without pretending to know this machine's layout.
	 */
	browse(path: string): Promise<FsListing> {
		const home = "/home/dev";
		const tree: Record<string, string[]> = {
			[home]: ["litepi-web", "notes", ".config"],
			[`${home}/litepi-web`]: ["docs", "server", "web", ".git"],
			[`${home}/litepi-web/docs`]: [],
			[`${home}/notes`]: ["2025"],
			[`${home}/notes/2025`]: [],
			[home + "/.config"]: [],
		};
		const current = path === "" ? home : path;
		const names = tree[current];
		if (names === undefined) {
			return Promise.reject(new Error(`不是目录，或演示数据里没有：${current}`));
		}
		const parent = current === "/" ? null : current.slice(0, current.lastIndexOf("/")) || "/";
		return Promise.resolve({
			path: current,
			parent,
			separator: "/",
			home,
			roots: [
				{ label: "~", path: home },
				{ label: "/", path: "/" },
			],
			entries: names.map((name) => ({
				name,
				path: current === "/" ? `/${name}` : `${current}/${name}`,
				hidden: name.startsWith("."),
			})),
			truncated: false,
			problems: [],
		});
	}

	skill(path: string): Promise<{ path: string; text: string; bytes: number }> {
		const text = `---\nname: ${path.split("/").at(-2) ?? "skill"}\ndescription: demo skill\n---\n\n# 演示技能\n\n这是演示数据，真连接 bridge 时会读出 SKILL.md 的全文。\n`;
		return Promise.resolve({ path, text, bytes: text.length });
	}

	projectFile(path: string): Promise<{ path: string; text: string; bytes: number }> {
		const text = `// demo: ${path}\n{\n  "steeringMode": "all"\n}\n`;
		return Promise.resolve({ path: `/home/dev/litepi-web/${path}`, text, bytes: text.length });
	}

	providers(): Promise<ProviderSnapshot> {
		return Promise.resolve(this.providerSnapshot());
	}

	saveProvider(input: ProviderInput): Promise<ProviderSnapshot> {
		const before = this.demoProviders.find((provider) => provider.id === input.id);
		const credential =
			input.apiKey === undefined ? (before?.credential ?? null) : input.apiKey.length > 0 ? "config" : null;
		this.demoProviders = [
			...this.demoProviders.filter((provider) => provider.id !== input.id),
			{
				id: input.id,
				...(input.name === undefined ? {} : { name: input.name }),
				baseUrl: input.baseUrl,
				api: input.api,
				models: input.models.map((model) => ({
					id: model.id,
					...(model.name === undefined ? {} : { name: model.name }),
					...(model.contextWindow === undefined ? {} : { contextWindow: model.contextWindow }),
				})),
				credential,
				builtin: false,
				oauthCredential: false,
				oauth: false,
				env: [],
				fromConfig: true,
				liveModels: before?.liveModels ?? 0,
			},
		];
		return Promise.resolve(this.providerSnapshot());
	}

	probeProvider(provider: string): Promise<ProviderProbe> {
		const known = this.demoProviders.some((entry) => entry.id === provider);
		return Promise.resolve(
			known
				? { ok: true, status: 200, detail: "HTTP 200 · 12 个模型（演示）", ms: 128 }
				: { ok: false, detail: "演示模式：未知供应商", ms: 0 },
		);
	}

	removeProvider(id: string): Promise<ProviderSnapshot> {
		this.demoProviders = this.demoProviders.filter((provider) => provider.id !== id);
		return Promise.resolve(this.providerSnapshot());
	}

	setProviderKey(provider: string, key: string | null): Promise<ProviderSnapshot> {
		this.demoProviders = this.demoProviders.map((entry) =>
			entry.id === provider ? { ...entry, credential: key !== null ? "auth" : null } : entry,
		);
		return Promise.resolve(this.providerSnapshot());
	}

	signOutProvider(provider: string): Promise<ProviderSnapshot> {
		this.demoProviders = this.demoProviders.map((entry) =>
			entry.id === provider && entry.credential === "auth" ? { ...entry, credential: null } : entry,
		);
		return Promise.resolve(this.providerSnapshot());
	}

	reloadModels(): Promise<BootstrapPayload> {
		return this.bootstrap();
	}

	private demoProviders: ProviderView[] = [
		{
			id: "anthropic",
			name: "Anthropic",
			models: [{ id: "claude-sonnet-4-5", name: "Claude Sonnet 4.5", contextWindow: 200000 }],
			credential: "auth",
			builtin: true,
			oauth: true,
			oauthCredential: false,
			env: ["ANTHROPIC_API_KEY"],
			fromConfig: false,
			liveModels: 1,
		},
		{
			id: "demo-endpoint",
			name: "演示兼容端点",
			baseUrl: "https://api.example.com/v1",
			api: "openai-completions",
			models: [{ id: "demo-model", name: "Demo Model", contextWindow: 128000 }],
			credential: null,
			builtin: false,
			oauth: false,
			oauthCredential: false,
			env: [],
			fromConfig: true,
			liveModels: 0,
		},
	];

	private providerSnapshot(): ProviderSnapshot {
		const catalog: ProviderCatalogEntry[] = this.demoProviders
			.map((provider) => ({
				id: provider.id,
				name: provider.name ?? provider.id,
				credential: provider.credential,
				oauthCredential: provider.credential === "auth" && provider.oauth,
				builtin: provider.builtin,
				oauth: provider.oauth,
				env: provider.env,
			}))
			.sort((left, right) => Number(right.credential !== null) - Number(left.credential !== null));
		return {
			modelsFile: "~/.pi/agent/models.json",
			authFile: "~/.pi/agent/auth.json",
			providers: this.demoProviders,
			catalog,
		};
	}

	subscribe(onEvent: (event: PiEvent) => void, onLink?: (up: boolean) => void): () => void {
		this.listeners.add(onEvent);
		// Demo data never disconnects, so the link is always up.
		onLink?.(true);
		return () => this.listeners.delete(onEvent);
	}

	clearQueue(): Promise<void> {
		return Promise.resolve();
	}

	liveState(): Promise<{ state: SessionState; stats: SessionStats }> {
		return Promise.resolve({
			state: {
				sessionId: "3f9c1a2b",
				sessionFile: this.session ?? sessionPaths()[0],
				sessionName: this.sessionName,
				model: this.model,
				thinkingLevel: this.thinking,
				isStreaming: this.running,
				isCompacting: false,
				autoCompactionEnabled: this.autoCompaction,
				autoRetryEnabled: this.autoRetry,
				steeringMode: this.steeringMode,
				followUpMode: this.followUpMode,
				messageCount: this.messages.length,
				pendingMessageCount: 0,
			},
			stats: statsFor(this.messages),
		});
	}

	prompt(text: string, _options?: PromptOptions): Promise<void> {
		this.stopTimers();
		this.running = true;
		const turnTimestamp = Date.now();
		this.messages = [...this.messages, { role: "user", content: text, timestamp: turnTimestamp }];
		this.emit({ type: "agent_start" });
		this.emit({ type: "message_start", message: { role: "user", content: text, timestamp: turnTimestamp } });
		this.emit({ type: "message_end", message: { role: "user", content: text, timestamp: turnTimestamp } });
		this.emit({
			type: "message_start",
			message: { role: "assistant", content: [], usage: USAGE, timestamp: turnTimestamp },
		});

		const thinkingText =
			"先读 bridge 的形状：一次 prompt 应该是 HTTP 202 就返回，正文全部走 SSE。工具输出按 toolCallId 归并，结束事件带 durationMs。";
		const tool = scriptedToolCall();
		const steps: Array<() => void> = [];

		for (const piece of chunk(thinkingText, 6)) {
			steps.push(() => {
				this.emit({
					type: "message_update",
					usage: USAGE,
					assistantMessageEvent: { type: "thinking_delta", contentIndex: 0, delta: piece },
				});
			});
		}
		steps.push(() => {
			this.emit({
				type: "message_update",
				usage: USAGE,
				assistantMessageEvent: { type: "toolcall_start", contentIndex: 1, id: tool.id, toolName: tool.name },
			});
		});
		steps.push(() => {
			this.emit({
				type: "tool_execution_start",
				toolCallId: tool.id,
				toolName: tool.name,
				args: { command: "ls && wc -l server/*.ts" },
			});
		});
		steps.push(() => {
			this.emit({
				type: "tool_execution_update",
				toolCallId: tool.id,
				toolName: tool.name,
				partialResult: "bin\ndocs\nscripts\nserver\n  server/main.ts\n  server/routes.ts",
			});
		});
		steps.push(() => {
			this.emit({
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
			steps.push(() => {
				this.emit({
					type: "message_update",
					usage: USAGE,
					assistantMessageEvent: { type: "text_delta", contentIndex: 2, delta: piece },
				});
			});
		}
		steps.push(() => {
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
			this.messages = [...this.messages, assistant];
			this.emit({ type: "message_end", message: assistant });
			this.emit({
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
			this.emit({ type: "agent_end", messages: [], willRetry: false });
			this.running = false;
			this.emit({ type: "agent_settled", aborted: false });
		});

		let delay = 260;
		for (const step of steps) {
			const timer = window.setTimeout(() => {
				this.timers.delete(timer);
				step();
			}, delay);
			this.timers.add(timer);
			delay += 55;
		}
		return Promise.resolve();
	}

	abort(): Promise<void> {
		this.stopTimers();
		this.running = false;
		this.emit({ type: "agent_end", messages: [], willRetry: false });
		this.emit({ type: "agent_settled", aborted: true });
		return Promise.resolve();
	}

	private emit(event: PiEvent): void {
		for (const listener of [...this.listeners]) listener(event);
	}

	private stopTimers(): void {
		for (const timer of this.timers) window.clearTimeout(timer);
		this.timers.clear();
	}
}

function chunk(text: string, size: number): string[] {
	const pieces: string[] = [];
	for (let index = 0; index < text.length; index += size) {
		pieces.push(text.slice(index, index + size));
	}
	return pieces;
}
