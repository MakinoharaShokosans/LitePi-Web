/**
 * pi's `settings.json` as a dialog may edit it: which keys the console knows, how each
 * one is read back, and how one leaf is written without losing anything else.
 *
 * The bridge does not import pi's modules, so the field table below is a copy of
 * `docs/settings.md` (pi 1.7.0) restricted to the keys a headless console can use:
 * terminal-only keys (`theme`, `tuiMode`, `terminal.*`, …) are deliberately absent.
 * Every other key in the file belongs to pi or to the person who typed it, so it is
 * preserved untouched and only reported as unmanaged.
 *
 * A hand-edited file must never break the dialog: a value the table rejects becomes a
 * `problem` and shows its default, and a file that is not JSON at all still yields a
 * snapshot. Writing is the opposite — it is validated before anything is touched, and
 * a file it cannot parse is refused rather than overwritten.
 */

import { chmod, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { SettingField, SettingScope, SettingsSnapshot } from "../shared/types.ts";
import { HttpError } from "./http-error.ts";

export const SETTINGS_SCHEMA_URL = "https://pi.dev/schemas/settings.schema.json";

const SETTINGS_FILE = "settings.json";
/** A project keeps its pi configuration inside its own `.pi` directory. */
const PROJECT_SETTINGS_DIR = ".pi";
/** The file may hold proxy credentials, so our own writes stay owner-only. */
const FILE_MODE = 0o600;

/** The keys the settings dialog edits, in the order the dialog paints them. */
export const SETTINGS_FIELDS: readonly SettingField[] = [
	{
		path: "defaultProvider",
		group: "model",
		kind: "string",
		label: "默认服务商",
		hint: "启动时优先使用的服务商 ID，如 anthropic；留空则自动选择。",
	},
	{
		path: "defaultModel",
		group: "model",
		kind: "string",
		label: "默认模型",
		hint: "启动时使用的模型 ID；留空则自动选择。",
	},
	{
		path: "defaultThinkingLevel",
		group: "model",
		kind: "enum",
		options: ["off", "minimal", "low", "medium", "high", "xhigh", "max"],
		default: "medium",
		label: "默认思考级别",
		hint: "启动时的思考强度；xhigh 与 max 只在支持它们的模型上生效。",
	},
	{
		path: "enabledModels",
		group: "model",
		kind: "string-list",
		label: "可选模型",
		hint: "参与模型切换的匹配模式，如 anthropic/*；留空表示全部可用模型。",
	},
	{
		path: "hideThinkingBlock",
		group: "interaction",
		kind: "boolean",
		default: false,
		label: "隐藏思考块",
		hint: "会话记录中不显示模型的思考内容。",
	},
	{
		path: "notices.cacheMisses",
		group: "interaction",
		kind: "boolean",
		default: false,
		label: "缓存未命中提示",
		hint: "提示词缓存被大段重算（例如切换模型或空闲之后）时给出说明。",
	},
	{
		path: "notices.cacheWarming",
		group: "interaction",
		kind: "boolean",
		default: false,
		label: "预热费用提示",
		hint: "显示缓存预热请求花掉的费用。",
	},
	{
		path: "notices.compactionCosts",
		group: "interaction",
		kind: "boolean",
		default: false,
		label: "压缩费用提示",
		hint: "显示压缩与分支摘要的费用。",
	},
	{
		path: "notices.reasoningDrops",
		group: "interaction",
		kind: "boolean",
		default: false,
		label: "推理丢失提示",
		hint: "服务商从请求中丢弃推理条目时给出提示。",
	},
	{
		path: "steeringMode",
		group: "interaction",
		kind: "enum",
		options: ["all", "one-at-a-time"],
		default: "one-at-a-time",
		label: "插话模式",
		hint: "排队中的插话一次性全部送达，还是一条一条送达。",
	},
	{
		path: "followUpMode",
		group: "interaction",
		kind: "enum",
		options: ["all", "one-at-a-time"],
		default: "one-at-a-time",
		label: "追问模式",
		hint: "排队中的追问一次性全部送达，还是一条一条送达。",
	},
	{
		path: "defaultProjectTrust",
		group: "interaction",
		kind: "enum",
		options: ["ask", "always", "never"],
		default: "ask",
		agentOnly: true,
		label: "默认项目信任",
		hint: "没有信任记录的项目如何处理；只能在全局设置中修改。",
	},
	{
		path: "cacheWarming",
		group: "model",
		kind: "enum",
		options: ["off", "streaming", "idle"],
		default: "idle",
		agentOnly: true,
		label: "缓存预热",
		hint: "在运行期间保持提示词缓存，idle 还覆盖运行结束后 30 分钟；只能在全局设置中修改。",
	},
	{
		path: "defaultTools",
		group: "tools",
		kind: "string-list",
		default: ["read", "bash", "edit", "write"],
		label: "默认工具",
		hint: "启动时启用的工具；+name 追加、-name 移除，空数组关闭全部内置工具。",
	},
	{
		path: "codemode.mode",
		group: "tools",
		kind: "enum",
		options: ["on", "only"],
		default: "on",
		label: "代码模式呈现",
		hint: "on 只给已声明的工具补说明；only 隐藏其它工具，全部经代码模式调用。",
	},
	{
		path: "codemode.inlineBudget",
		group: "tools",
		kind: "number",
		default: 3000,
		min: 0,
		label: "代码模式说明预算",
		hint: "工具声明可占用的估算 token 数，放不下的工具改用工具搜索查找。",
	},
	{
		path: "enableSkillCommands",
		group: "tools",
		kind: "boolean",
		default: true,
		label: "技能命令",
		hint: "把技能注册成 /skill:name 命令。",
	},
	{
		path: "compaction.enabled",
		group: "compaction",
		kind: "boolean",
		default: true,
		label: "自动压缩",
		hint: "上下文将满时自动压缩历史。",
	},
	{
		path: "compaction.reserveTokens",
		group: "compaction",
		kind: "number",
		default: 16384,
		min: 0,
		label: "压缩保留 tokens",
		hint: "剩余上下文低于该 token 数时开始自动压缩。",
	},
	{
		path: "compaction.keepRecentTokens",
		group: "compaction",
		kind: "number",
		default: 20000,
		min: 0,
		label: "保留最近 tokens",
		hint: "压缩时不做摘要、原样保留的最近上下文长度。",
	},
	{
		path: "transport",
		group: "network",
		kind: "enum",
		options: ["auto", "sse", "websocket", "websocket-cached"],
		default: "auto",
		label: "传输方式",
		hint: "支持多种传输的服务商优先使用哪一种。",
	},
	{
		path: "httpProxy",
		group: "network",
		kind: "string",
		agentOnly: true,
		label: "HTTP 代理",
		hint: "pi 自己发起的请求使用的代理地址；只能在全局设置中修改。",
	},
	{
		path: "httpIdleTimeoutMs",
		group: "network",
		kind: "number",
		default: 300000,
		min: 0,
		label: "HTTP 空闲超时",
		hint: "请求头与响应体的空闲超时，单位毫秒；0 表示不限制。",
	},
	{
		path: "websocketConnectTimeoutMs",
		group: "network",
		kind: "number",
		default: 15000,
		min: 0,
		label: "WebSocket 连接超时",
		hint: "WebSocket 建连超时，单位毫秒；0 表示不限制。",
	},
	{
		path: "retry.enabled",
		group: "network",
		kind: "boolean",
		default: true,
		label: "自动重试",
		hint: "服务商偶发失败时由 pi 自动重试一整轮。",
	},
	{
		path: "retry.maxRetries",
		group: "network",
		kind: "number",
		default: 3,
		min: 0,
		max: 20,
		label: "重试次数",
		hint: "一整轮最多重试几次。",
	},
	{
		path: "retry.baseDelayMs",
		group: "network",
		kind: "number",
		default: 2000,
		min: 0,
		label: "重试初始延迟",
		hint: "指数退避的第一次等待时长，单位毫秒。",
	},
	{
		path: "retry.maxAgentDelayMs",
		group: "network",
		kind: "number",
		default: 60000,
		min: 0,
		label: "重试最大延迟",
		hint: "单次重试等待的上限，单位毫秒。",
	},
	{
		path: "retry.provider.maxRetries",
		group: "network",
		kind: "number",
		default: 0,
		min: 0,
		max: 10,
		label: "服务商重试次数",
		hint: "请求级的重试次数；除必要外保持 0，否则会推迟配额错误的上报。",
	},
	{
		path: "retry.provider.maxRetryDelayMs",
		group: "network",
		kind: "number",
		default: 60000,
		min: 0,
		label: "服务商最大延迟",
		hint: "服务商要求的等待上限，单位毫秒；0 表示不限制。",
	},
	{
		path: "shellPath",
		group: "shell",
		kind: "string",
		label: "Shell 路径",
		hint: "执行命令使用的 shell 可执行文件；支持 ~ 开头。",
	},
	{
		path: "shellCommandPrefix",
		group: "shell",
		kind: "string",
		label: "命令前缀",
		hint: "每条 shell 命令之前都会加上的内容。",
	},
	{
		path: "npmCommand",
		group: "shell",
		kind: "string-list",
		label: "npm 命令",
		hint: "查找与安装包时使用的命令及其参数。",
	},
	{
		path: "packages",
		group: "resources",
		kind: "string-list",
		label: "包",
		hint: "npm、git 或本地路径形式的 pi 包来源。",
	},
	{
		path: "extensions",
		group: "resources",
		kind: "string-list",
		label: "扩展",
		hint: "扩展文件或目录；builtin:<名称> 指内置扩展。",
	},
	{
		path: "skills",
		group: "resources",
		kind: "string-list",
		label: "技能",
		hint: "技能文件或目录；支持 !pattern 排除。",
	},
	{
		path: "prompts",
		group: "resources",
		kind: "string-list",
		label: "提示词模板",
		hint: "提示词模板文件或目录。",
	},
	{
		path: "themes",
		group: "resources",
		kind: "string-list",
		label: "主题",
		hint: "主题文件或目录，供终端界面使用。",
	},
	{
		path: "sessionDir",
		group: "resources",
		kind: "string",
		label: "会话目录",
		hint: "会话文件存放目录；相对路径从工作目录算起。",
	},
	{
		path: "sessionShareDestination",
		group: "resources",
		kind: "enum",
		options: ["auto", "gist", "radius"],
		default: "auto",
		label: "分享目标",
		hint: "/share 使用的位置；auto 已登录 Radius 时用它，否则建 gist。",
	},
];

/** One node of the field table read as a tree, so a dotted path can be walked. */
interface PathNode {
	children: Map<string, PathNode>;
}

function buildTree(fields: readonly SettingField[]): PathNode {
	const root: PathNode = { children: new Map() };
	for (const field of fields) {
		let node = root;
		for (const segment of field.path.split(".")) {
			let child = node.children.get(segment);
			if (child === undefined) {
				child = { children: new Map() };
				node.children.set(segment, child);
			}
			node = child;
		}
	}
	return root;
}

const FIELD_TREE = buildTree(SETTINGS_FIELDS);
const FIELD_BY_PATH = new Map(SETTINGS_FIELDS.map((field) => [field.path, field]));

/** The absolute file a scope names; a project scope without a cwd cannot resolve one. */
export function settingsPath(agentDir: string, cwd: string | null, scope: SettingScope): string {
	if (scope === "agent") return join(agentDir, SETTINGS_FILE);
	if (cwd === null) throw HttpError.badRequest("project settings need a cwd");
	return join(cwd, PROJECT_SETTINGS_DIR, SETTINGS_FILE);
}

interface RawSettings {
	exists: boolean;
	/** Absent when the file is not a JSON object; `problem` then says why. */
	data?: Record<string, unknown>;
	problem?: string;
}

function describeJsonType(value: unknown): string {
	if (value === null) return "null";
	if (Array.isArray(value)) return "数组";
	return typeof value === "string" ? "字符串" : typeof value === "number" ? "数字" : typeof value;
}

/** Reads the file without judging it: absence and breakage are both facts to report. */
async function readRaw(path: string): Promise<RawSettings> {
	const text = await readFile(path, "utf8").catch(() => null);
	if (text === null) return { exists: false };
	let parsed: unknown;
	try {
		parsed = JSON.parse(text);
	} catch (cause) {
		const reason = cause instanceof Error ? cause.message : String(cause);
		return { exists: true, problem: `${path} 不是有效的 JSON：${reason}` };
	}
	if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
		return { exists: true, problem: `${path} 应为 JSON 对象，实际是${describeJsonType(parsed)}` };
	}
	return { exists: true, data: parsed as Record<string, unknown> };
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The values a missing file implies; arrays are copied so the table stays frozen. */
function defaultValues(): Record<string, unknown> {
	const values: Record<string, unknown> = {};
	for (const field of SETTINGS_FIELDS) {
		if (field.default !== undefined) values[field.path] = structuredClone(field.default);
	}
	return values;
}

/** What a dotted path points at in the file: whether it says anything, and what it says. */
interface LeafLookup {
	written: boolean;
	value: unknown;
}

/** Walks the dotted segments; a parent that is not an object has no leaf to read. */
function readLeaf(data: Record<string, unknown>, segments: readonly string[]): LeafLookup {
	let current: unknown = data;
	for (const segment of segments) {
		if (!isRecord(current)) return { written: false, value: undefined };
		current = current[segment];
	}
	return { written: current !== undefined, value: current };
}

function expectationOf(field: SettingField): string {
	switch (field.kind) {
		case "boolean":
			return "布尔值 true / false";
		case "number":
			return "数字";
		case "string":
			return "字符串";
		case "enum":
			return `以下之一：${(field.options ?? []).join(" / ")}`;
		case "string-list":
			return "字符串数组";
	}
}

/** Whether a stored value satisfies its descriptor; ranges are a write rule, not a read one. */
function valueFits(field: SettingField, value: unknown): boolean {
	switch (field.kind) {
		case "boolean":
			return typeof value === "boolean";
		case "number":
			return typeof value === "number" && Number.isFinite(value);
		case "string":
			return typeof value === "string";
		case "enum":
			return typeof value === "string" && (field.options ?? []).includes(value);
		case "string-list":
			return Array.isArray(value) && value.every((item) => typeof item === "string");
	}
}

/**
 * Collects unmanaged keys once, at the top-most key that is not in the table.
 *
 * `compaction.modelOverrides` is unmanaged while `compaction.enabled` is not, so a
 * managed parent is descended into and only its unmanaged children are named.
 */
function collectUnknownKeys(
	data: Record<string, unknown>,
	node: PathNode,
	prefix: string,
	into: string[],
): void {
	for (const [key, value] of Object.entries(data)) {
		// The schema hint is the console's own bookmark, not a setting to report.
		if (prefix.length === 0 && key === "$schema") continue;
		const dotted = prefix.length === 0 ? key : `${prefix}.${key}`;
		const child = node.children.get(key);
		if (child === undefined) {
			into.push(dotted);
			continue;
		}
		if (child.children.size > 0 && isRecord(value)) collectUnknownKeys(value, child, dotted, into);
	}
}

/** A short, single-line rendering of a stored value for a problem line. */
function snippet(value: unknown): string {
	const text = JSON.stringify(value) ?? String(value);
	return text.length > 60 ? `${text.slice(0, 57)}...` : text;
}

/** Field path → the value in effect: the file's own when it fits, its default otherwise. */
function resolveValues(data: Record<string, unknown>, problems: string[]): Record<string, unknown> {
	const values = defaultValues();
	for (const field of SETTINGS_FIELDS) {
		const leaf = readLeaf(data, field.path.split("."));
		if (!leaf.written) continue;
		if (!valueFits(field, leaf.value)) {
			problems.push(`${field.path}：应为${expectationOf(field)}，文件中的值是 ${snippet(leaf.value)}`);
			continue;
		}
		values[field.path] = leaf.value;
	}
	return values;
}

/** The unmanaged keys of a whole file, as `readSettings` reports them. */
function reportUnknownKeys(data: Record<string, unknown>): string[] {
	const unknownKeys: string[] = [];
	collectUnknownKeys(data, FIELD_TREE, "", unknownKeys);
	return unknownKeys;
}

/** Everything the settings dialog paints: the file's values, resolved against the table. */
export async function readSettings(
	agentDir: string,
	cwd: string | null,
	scope: SettingScope,
): Promise<SettingsSnapshot> {
	const path = settingsPath(agentDir, cwd, scope);
	const raw = await readRaw(path);
	const data = raw.data ?? {};
	const problems: string[] = [];
	if (raw.problem !== undefined) problems.push(raw.problem);

	return {
		scope,
		path,
		exists: raw.exists,
		values: resolveValues(data, problems),
		unknownKeys: reportUnknownKeys(data),
		problems,
		fields: [...SETTINGS_FIELDS],
		schemaUrl: SETTINGS_SCHEMA_URL,
	};
}

/**
 * Rejects a patch entry the descriptor cannot accept; `null` (a delete) is otherwise fine.
 *
 * `agentOnly` is checked before the value: pi ignores those keys in a project file, so a
 * project patch that names one is always a mistake, whether it writes or deletes.
 */
function requirePatchValue(path: string, field: SettingField, value: unknown, scope: SettingScope): void {
	if (field.agentOnly === true && scope === "project") {
		throw HttpError.badRequest(`${path} can only be set in the agent settings, not in a project`);
	}
	if (value === null) return;
	switch (field.kind) {
		case "boolean":
			if (typeof value !== "boolean") throw HttpError.badRequest(`${path} must be true or false`);
			return;
		case "number":
			requirePatchNumber(path, field, value);
			return;
		case "string":
			if (typeof value !== "string") throw HttpError.badRequest(`${path} must be a string`);
			return;
		case "enum":
			if (typeof value !== "string" || !(field.options ?? []).includes(value)) {
				throw HttpError.badRequest(`${path} must be one of: ${(field.options ?? []).join(", ")}`);
			}
			return;
		case "string-list":
			if (!Array.isArray(value) || !value.every((item) => typeof item === "string")) {
				throw HttpError.badRequest(`${path} must be an array of strings`);
			}
			return;
	}
}

/** A numeric patch value: a real number, and inside whatever range the field declares. */
function requirePatchNumber(path: string, field: SettingField, value: unknown): void {
	// A numeric string would reach pi as text, and NaN/Infinity are not JSON at all.
	if (typeof value !== "number" || !Number.isFinite(value)) {
		throw HttpError.badRequest(`${path} must be a finite number`);
	}
	if (field.min !== undefined && value < field.min) {
		throw HttpError.badRequest(`${path} must be at least ${field.min}`);
	}
	if (field.max !== undefined && value > field.max) {
		throw HttpError.badRequest(`${path} must be at most ${field.max}`);
	}
}

/** Deletes one leaf; its parent stays, so a hand-written sibling is untouched. */
function deleteLeaf(data: Record<string, unknown>, segments: readonly string[]): void {
	let parent: Record<string, unknown> = data;
	for (const segment of segments.slice(0, -1)) {
		const next = parent[segment];
		if (!isRecord(next)) return;
		parent = next;
	}
	const leaf = segments[segments.length - 1];
	if (leaf !== undefined) delete parent[leaf];
}

/** Writes one leaf, creating the objects the dotted path names. */
function setLeaf(data: Record<string, unknown>, segments: readonly string[], value: unknown): void {
	let parent: Record<string, unknown> = data;
	for (const segment of segments.slice(0, -1)) {
		const next = parent[segment];
		if (isRecord(next)) {
			parent = next;
			continue;
		}
		// The path needs an object here; a scalar in its place was already reported as a
		// problem by readSettings, so replacing it is the only way to store the value.
		const created: Record<string, unknown> = {};
		parent[segment] = created;
		parent = created;
	}
	const leaf = segments[segments.length - 1];
	if (leaf !== undefined) parent[leaf] = value;
}

/** Writes JSON atomically and owner-only; a failed rename leaves the old file alone. */
async function writeObject(path: string, data: unknown): Promise<void> {
	await mkdir(dirname(path), { recursive: true, mode: 0o700 });
	const temporary = `${path}.${process.pid}.tmp`;
	await writeFile(temporary, `${JSON.stringify(data, null, 2)}\n`, { encoding: "utf8", mode: FILE_MODE });
	await chmod(temporary, FILE_MODE);
	await rename(temporary, path);
}

/**
 * Applies dotted-path edits to one `settings.json` and returns the file as it now reads.
 *
 * The patch is validated before the disk is touched, so a bad value cannot leave a
 * half-written file. Everything the table does not name — including `$schema` when the
 * file already has one — is merged around, never replaced.
 */
export async function writeSettingsPatch(
	agentDir: string,
	cwd: string | null,
	scope: SettingScope,
	patch: Record<string, unknown>,
): Promise<SettingsSnapshot> {
	const path = settingsPath(agentDir, cwd, scope);
	const entries = Object.entries(patch);
	// An empty patch is a no-op: a dialog that changed nothing must not create a file.
	if (entries.length === 0) return readSettings(agentDir, cwd, scope);

	for (const [field, value] of entries) {
		const descriptor = FIELD_BY_PATH.get(field);
		if (descriptor === undefined) throw HttpError.badRequest(`unknown setting: ${field}`);
		requirePatchValue(field, descriptor, value, scope);
	}

	const raw = await readRaw(path);
	if (raw.exists && raw.data === undefined) {
		throw HttpError.badRequest(`${path} is not a JSON object; fix the file before saving settings`);
	}
	const data = raw.data ?? {};
	for (const [field, value] of entries) {
		const segments = field.split(".");
		if (value === null) deleteLeaf(data, segments);
		else setLeaf(data, segments, value);
	}
	data.$schema ??= SETTINGS_SCHEMA_URL;
	await writeObject(path, data);
	return readSettings(agentDir, cwd, scope);
}
