/**
 * The demo's configuration fixtures: settings fields, the project's `.pi` files, the agent
 * directory's prompts and MCP entry, the skills, the slash commands, and the in-memory
 * settings the dialog has saved.
 */

import type {
	CommandInfo,
	McpServerView,
	ProjectConfigSnapshot,
	ProjectFileView,
	SettingField,
	SettingScope,
	SettingsSnapshot,
	SkillView,
	ThinkingLevel,
} from "../types.ts";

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

/** The project's `.pi` files, one of them missing, so the panel shows both states. */
const DEMO_PROJECT_FILES: ProjectFileView[] = [
	{ name: "settings.json", path: ".pi/settings.json", absolutePath: "/home/dev/litepi-web/.pi/settings.json", exists: true, bytes: 148, updatedAt: "2025-02-11T09:12:00.000Z", protected: true },
	{ name: "mcp.json", path: ".pi/mcp.json", absolutePath: "/home/dev/litepi-web/.pi/mcp.json", exists: false, protected: true },
	{ name: "SYSTEM.md", path: ".pi/SYSTEM.md", absolutePath: "/home/dev/litepi-web/.pi/SYSTEM.md", exists: true, bytes: 612, updatedAt: "2025-01-30T18:04:00.000Z", protected: true },
	{ name: "AGENTS.md", path: "AGENTS.md", absolutePath: "/home/dev/litepi-web/AGENTS.md", exists: true, bytes: 2048, updatedAt: "2025-02-10T07:41:00.000Z", protected: false },
];

/** Prompt files the agent directory contributes to every project. */
const DEMO_AGENT_FILES: ProjectFileView[] = [
	{ name: "SYSTEM.md", path: "SYSTEM.md", absolutePath: "/home/dev/.pi/agent/SYSTEM.md", exists: false, protected: false },
	{ name: "prompts", path: "prompts", absolutePath: "/home/dev/.pi/agent/prompts", exists: true, entries: 4, protected: false },
];

/** One agent-level MCP server, loaded, so the section is not empty. */
const DEMO_MCP_SERVERS: McpServerView[] = [
	{ name: "filesystem", source: "agent", transport: "stdio", command: "npx -y @modelcontextprotocol/server-filesystem .", loaded: true, problems: [] },
];

/** The demo project is never trusted, so pi would report this. */
const DEMO_PROJECT_PROBLEMS = ["这个目录没有被 pi 信任，.pi 里的设置、MCP、扩展开关都不会被加载"];

/** Three skills: two the demo loads and one it marks broken for want of a description. */
const DEMO_SKILLS: SkillView[] = [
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
];

/** The slash commands the demo offers: two prompts and the skill the console is built with. */
export const DEMO_COMMANDS: CommandInfo[] = [
	{ name: "compact", description: "压缩当前会话上下文", source: "prompt" },
	{ name: "review", description: "审查未提交的改动", source: "prompt" },
	{ name: "web-console", description: "Web 控制台接入约定", source: "skill" },
];

/** The settings dialog's data: field defaults, the current thinking level, what was saved. */
function settingsSnapshot(
	scope: SettingScope,
	thinking: ThinkingLevel,
	saved: Record<string, unknown>,
): SettingsSnapshot {
	const values: Record<string, unknown> = {};
	for (const field of DEMO_FIELDS) values[field.path] = field.default;
	values.defaultThinkingLevel = thinking;
	return {
		scope,
		path: scope === "agent" ? "/home/dev/.pi/agent/settings.json" : "/home/dev/litepi-web/.pi/settings.json",
		exists: true,
		values: { ...values, ...saved },
		unknownKeys: ["theme", "terminal"],
		problems: [],
		fields: DEMO_FIELDS,
		schemaUrl: "https://pi.dev/schemas/settings.schema.json",
	};
}

/** The demo project is never trusted, so the bridge would report the same problems. */
function projectConfigSnapshot(cwd: string): ProjectConfigSnapshot {
	return {
		cwd,
		trust: "undecided",
		trustFile: "/home/dev/.pi/agent/trust.json",
		files: DEMO_PROJECT_FILES,
		agentFiles: DEMO_AGENT_FILES,
		mcp: DEMO_MCP_SERVERS,
		problems: DEMO_PROJECT_PROBLEMS,
	};
}

/** A skill file: a front-matter body, no real file behind it. */
export function skillFile(path: string): { path: string; text: string; bytes: number } {
	const text = `---\nname: ${path.split("/").at(-2) ?? "skill"}\ndescription: demo skill\n---\n\n# 演示技能\n\n这是演示数据，真连接 bridge 时会读出 SKILL.md 的全文。\n`;
	return { path, text, bytes: text.length };
}

/** A project file: the demo's own `steeringMode` sample, whatever path was asked for. */
export function projectFileSample(path: string): { path: string; text: string; bytes: number } {
	const text = `// demo: ${path}\n{\n  "steeringMode": "all"\n}\n`;
	return { path: `/home/dev/litepi-web/${path}`, text, bytes: text.length };
}

/** The demo's configuration surface: what the dialog saved, plus the fixed fixtures. */
export class DemoConfig {
	private saved: Record<string, unknown> = {};

	settings(scope: SettingScope, thinking: ThinkingLevel): SettingsSnapshot {
		return settingsSnapshot(scope, thinking, this.saved);
	}

	save(scope: SettingScope, thinking: ThinkingLevel, patch: Record<string, unknown>): SettingsSnapshot {
		this.saved = { ...this.saved, ...patch };
		return this.settings(scope, thinking);
	}

	projectConfig(cwd: string): ProjectConfigSnapshot {
		return projectConfigSnapshot(cwd);
	}

	skills(): { skills: SkillView[]; problems: string[] } {
		return { skills: DEMO_SKILLS, problems: [] };
	}
}
