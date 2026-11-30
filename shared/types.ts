/**
 * Wire types shared by the browser console and its pi bridge.
 *
 * Everything here is JSON that crosses a process boundary (bridge → browser),
 * so optional fields are everywhere and neither side trusts a field beyond the
 * guards in `client.ts` and `state/wire.ts`.
 */

export type ThinkingLevel = "off" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max";

export type Theme = "light" | "dark";

export interface ProjectInfo {
	/** Absolute working directory a session runs in. */
	cwd: string;
	/** Display name: the last path segment. */
	name: string;
}

export interface SessionSummary {
	path: string;
	id: string;
	cwd: string;
	name?: string;
	/** First user message, trimmed for the sidebar. */
	preview: string;
	messageCount: number;
	/** ISO timestamp of the newest entry. */
	updatedAt: string;
}

export interface ProjectSessions extends ProjectInfo {
	/** False when the working directory no longer exists, so it cannot be opened. */
	exists: boolean;
	sessions: SessionSummary[];
}

/** What a session has spent so far, per its own pi process. */
export interface SessionUsage {
	tokens: number;
	cost: number;
}

/** A session that has a pi process of its own behind it right now. */
export interface LiveSession {
	/** Absolute session file, the key every browser request carries. */
	path: string;
	/** True while that session is mid-turn, in any tab. */
	busy: boolean;
	/** When the process started; a session with no file yet is dated from here. */
	startedAt: number;
	/** Absent until the process reported its first stats. */
	usage?: SessionUsage;
	/** Tab that started the turn in flight, so another tab can name it. */
	origin?: string;
}

/**
 * Whether this bridge asks for a password, and whether this browser has given it.
 * `required: false` means the bridge is on loopback with no password configured.
 */
export interface AuthState {
	required: boolean;
	authenticated: boolean;
}

/** One file of a turn's change set, as the transcript's review panel shows it. */
export interface FileDiff {
	/** Workspace-relative path. */
	path: string;
	/** Unified diff text; empty when the file is new and untracked. */
	diff: string;
	insertions: number;
	deletions: number;
	/** False when the file cannot be put back: no git, untracked, or outside the repo. */
	revertable: boolean;
}

/** A turn's review payload: the diffs plus whether the workspace can be reverted. */
export interface DiffPayload {
	git: boolean;
	files: FileDiff[];
}

/** One page of an older conversation, read from the session file. */
export interface MessagePage {
	messages: PiMessage[];
	compactions: CompactionRecord[];
	/** False when this page starts at the first surviving entry. */
	hasMore: boolean;
	/** Offset to pass as `before` for the next page; 0 when there is none. */
	oldestOffset: number;
	/**
	 * How many user messages the file holds before this page, so a turn's `#N` counts from
	 * the start of the conversation instead of from the start of what happens to be painted.
	 */
	turnOffset: number;
}

/** A workspace the console knows about: running, or remembered from an earlier run. */
export interface WorkspaceInfo extends ProjectInfo {
	/** True while any of its sessions is mid-turn, so it must not be reaped. */
	busy: boolean;
	/** False for a remembered workspace that has no pi process yet. */
	running: boolean;
	/** The sessions of this workspace that have a process; empty when not running. */
	sessions: LiveSession[];
}

/** One entry of the `@` completion list, relative to the workspace root. */
export interface FileEntry {
	path: string;
	isDir: boolean;
}

/** An image attached to a prompt; `data` is base64 without the data URL prefix. */
export interface ImageAttachment {
	data: string;
	mimeType: string;
	name: string;
}

/** One model row of a provider in `models.json`, as the settings panel edits it. */
/** Cost in USD per million tokens, as `models.json` records it. */
export interface ModelCostInput {
	input?: number;
	output?: number;
	cacheRead?: number;
	cacheWrite?: number;
}

export interface ProviderModelInput {
	id: string;
	name?: string;
	contextWindow?: number;
	maxTokens?: number;
	reasoning?: boolean;
	image?: boolean;
	cost?: ModelCostInput;
	/** Merged into every request body; OpenAI-compatible APIs only. */
	samplingParams?: Record<string, unknown>;
}

/**
 * A field-wise change to a model pi already ships (`modelOverrides.<id>`).
 *
 * Object fields merge with the model's own value, so an override that names only
 * `cost.input` keeps the rest of the price; everything else replaces what was there.
 */
export interface ModelOverrideInput {
	id: string;
	name?: string;
	reasoning?: boolean;
	contextWindow?: number;
	maxTokens?: number;
	cost?: ModelCostInput;
	samplingParams?: Record<string, unknown>;
	/** Provider value per thinking level; `null` hides the level. */
	thinkingLevelMap?: Record<string, string | null>;
}

/** What the settings panel writes for one provider; `apiKey` omitted keeps the stored one. */
export interface ProviderInput {
	id: string;
	name?: string;
	baseUrl: string;
	api: string;
	/** Empty string clears the stored key; `undefined` keeps it. */
	apiKey?: string;
	/** Extra request headers; values resolve like `apiKey` (`$NAME`, `!command`). */
	headers?: Record<string, string>;
	/** Provider compatibility overrides, passed through as written. */
	compat?: Record<string, unknown>;
	/** Send the resolved key as `Authorization: Bearer`. */
	authHeader?: boolean;
	/** The Radius account flow; needs a baseUrl. */
	oauth?: "radius";
	models: ProviderModelInput[];
	/** Overrides for models the provider declares, or that pi ships. */
	modelOverrides?: ModelOverrideInput[];
}

/** A provider as the settings panel lists it. Keys are never included. */
export interface ProviderView {
	id: string;
	name?: string;
	baseUrl?: string;
	api?: string;
	models: {
		id: string;
		name?: string;
		contextWindow?: number;
		maxTokens?: number;
		reasoning?: boolean;
		/** True when the entry accepts image input. */
		image?: boolean;
		cost?: ModelCostInput;
		/** Names of the sampling-parameter keys, never their values. */
		samplingParams?: string[];
	}[];
	/** Header names only: a value may hold a key, and keys travel one way. */
	headers?: string[];
	/** Compatibility keys set for this provider. */
	compat?: string[];
	authHeader?: boolean;
	/** Which fields each `modelOverrides` entry sets. */
	modelOverrides?: { id: string; fields: string[] }[];
	/** Where a usable credential comes from; `null` means the provider is not configured. */
	credential: CredentialSource;
	/** True when pi ships this provider, so it needs no `models.json` entry. */
	builtin: boolean;
	/** True when pi can sign in to it with an account instead of an API key. */
	oauth: boolean;
	/** True when the stored `auth.json` credential is an account login, not an API key. */
	oauthCredential: boolean;
	/** Environment variables pi reads a key from; names only, never values. */
	env: string[];
	/** True when `models.json` defines it, so the panel may edit or remove it. */
	fromConfig: boolean;
	/** Models pi currently reports for this provider; 0 means pi does not see it. */
	liveModels: number;
}

/**
 * `config`: a key written in `models.json`; `auth`: a credential in `auth.json`;
 * `env`: an environment variable of the bridge, which pi inherits.
 */
export type CredentialSource = "config" | "auth" | "env" | null;

/** One row of the provider picker: every provider pi knows, configured or not. */
export interface ProviderCatalogEntry {
	id: string;
	name: string;
	credential: CredentialSource;
	/** True for the account-login kind of credential in `auth.json`. */
	oauthCredential: boolean;
	builtin: boolean;
	oauth: boolean;
	env: string[];
}

/** Result of one reachability probe against a configured provider's `baseUrl`. */
export interface ProviderProbe {
	ok: boolean;
	/** One line for the panel: status, model count, or the failure reason. */
	detail: string;
	status?: number;
	ms: number;
}

export interface ProviderSnapshot {
	modelsFile: string;
	authFile: string;
	providers: ProviderView[];
	/** Every provider the picker offers: pi's built-ins plus `models.json` entries. */
	catalog: ProviderCatalogEntry[];
}

export interface ModelChoice {
	provider: string;
	id: string;
	name: string;
	api: string;
	contextWindow: number;
	reasoning: boolean;
}

export interface ContextUsage {
	tokens: number | null;
	contextWindow: number;
	percent: number | null;
}

export interface SessionStats {
	sessionFile?: string;
	sessionId: string;
	userMessages: number;
	assistantMessages: number;
	toolCalls: number;
	toolResults: number;
	totalMessages: number;
	tokens: { input: number; output: number; cacheRead: number; cacheWrite: number; total: number };
	cost: number;
	contextUsage?: ContextUsage;
}

/** How pi delivers queued steering or follow-up messages. */
export type QueueMode = "all" | "one-at-a-time";

export interface SessionState {
	sessionId: string;
	sessionFile?: string;
	sessionName?: string;
	model?: ModelChoice;
	thinkingLevel: ThinkingLevel;
	isStreaming: boolean;
	isCompacting: boolean;
	autoCompactionEnabled: boolean;
	steeringMode?: QueueMode;
	followUpMode?: QueueMode;
	/**
	 * pi answers `get_state` without an auto-retry flag: the console knows only what it
	 * itself last set on this process, so `undefined` means "whatever pi started with".
	 */
	autoRetryEnabled?: boolean;
	messageCount: number;
	pendingMessageCount: number;
}

export interface CommandInfo {
	name: string;
	description?: string;
	source: "extension" | "prompt" | "skill";
}

// ---------------------------------------------------------------------------
// Messages (subset of AgentMessage that the console renders)
// ---------------------------------------------------------------------------

export interface TextBlock {
	type: "text";
	text: string;
}

export interface ThinkingBlock {
	type: "thinking";
	thinking: string;
	redacted?: boolean;
}

export interface ToolCallBlock {
	type: "toolCall";
	id: string;
	name: string;
	arguments: Record<string, unknown>;
}

export type ContentBlock = TextBlock | ThinkingBlock | ToolCallBlock | { type: "image"; mimeType?: string };

export interface PiUserMessage {
	role: "user";
	content: string | ContentBlock[];
	timestamp: number;
}

export interface PiAssistantMessage {
	role: "assistant";
	content: ContentBlock[];
	provider?: string;
	model?: string;
	stopReason?: string;
	errorMessage?: string;
	usage?: PiUsage;
	timestamp: number;
}

export interface PiToolResultMessage {
	role: "toolResult";
	toolCallId: string;
	toolName: string;
	content: ContentBlock[];
	isError?: boolean;
	timestamp: number;
}

export interface PiBashExecutionMessage {
	role: "bashExecution";
	command: string;
	output: string;
	exitCode?: number;
	cancelled?: boolean;
	timestamp: number;
}

export type PiMessage = PiUserMessage | PiAssistantMessage | PiToolResultMessage | PiBashExecutionMessage;

export interface PiUsage {
	input: number;
	output: number;
	cacheRead: number;
	cacheWrite: number;
	totalTokens: number;
	cost: { total: number };
}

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
	| ({ type: "extension_ui_request" } & ExtensionRequest);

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

/** A compaction that already happened: the seam pi cut between earlier turns and now. */
export interface CompactionRecord {
	/** Epoch milliseconds of the entry that folded the context. */
	at: number;
	summary: string;
	tokensBefore?: number;
}

export interface BootstrapPayload {
	project: ProjectInfo;
	/** Every workspace with a running pi process, in the order they were opened. */
	workspaces: WorkspaceInfo[];
	projects: ProjectSessions[];
	/** Null when the workspace has no session: opening one is the browser's call. */
	state: SessionState | null;
	/** `stopped` means the transcript was read from the file; nothing was spawned. */
	process: "stopped" | "running";
	/** True when older messages of this session exist (see `GET /api/messages`). */
	hasMore?: boolean;
	/** Offset of the oldest entry in `messages`, for the next page request. */
	oldestOffset?: number;
	/** User messages before `messages` began, so turn numbers are absolute. */
	turnOffset?: number;
	models: ModelChoice[];
	thinkingLevels: ThinkingLevel[];
	commands: CommandInfo[];
	stats: SessionStats;
	messages: PiMessage[];
	/** Compactions in this session's history, so a reload still shows where it was cut. */
	compactions: CompactionRecord[];
}

/** How loud a startup check is: an error blocks nothing but must be read. */
export type PreflightLevel = "ok" | "info" | "warn" | "error";

/** One line of the startup report, addressed to whoever runs the bridge. */
export interface PreflightCheck {
	/** Stable id (`pi.binary`, `agent.dir`, …) so the UI can label what it knows. */
	id: string;
	level: PreflightLevel;
	title: string;
	detail?: string;
}

/** Something the bridge changed on disk while starting up. */
export interface PreflightChange {
	kind:
		| "state_quarantined"
		| "workspace_pruned"
		| "sessions_trashed"
		| "sessions_dir_removed"
		| "secret_rotated"
		| "secret_repaired";
	/** Human-readable one-liner: what moved, from where, to where. */
	detail: string;
	cwd?: string;
	trashPath?: string;
}

export interface PreflightReport {
	/** True when no check came out at `error` level. */
	ok: boolean;
	/** ISO timestamp of the run. */
	ranAt: string;
	durationMs: number;
	checks: PreflightCheck[];
	changes: PreflightChange[];
	/**
	 * Projects whose directory is gone together with its parent: not mounted rather than
	 * deleted, so nothing was touched. The console can only offer to forget them.
	 */
	unmounted: string[];
}

// ---------------------------------------------------------------------------
// Settings (`settings.json`, `mcp.json`, the project's `.pi`, prompt files)
// ---------------------------------------------------------------------------

/** Which `settings.json` a dialog is looking at: the agent directory or a project's `.pi`. */
export type SettingScope = "agent" | "project";

/** How a field is edited: a switch, a number, one of a fixed set, text, or a list of text. */
export type SettingKind = "boolean" | "number" | "string" | "enum" | "string-list";

/** Sections of the settings dialog, in the order they are painted. */
export type SettingGroup =
	| "model"
	| "interaction"
	| "tools"
	| "compaction"
	| "network"
	| "shell"
	| "resources";

/**
 * One editable field of pi's `settings.json`.
 *
 * The bridge owns this table (`server/settings.ts`), not the browser: what pi accepts is
 * pi's business, and a field the console does not list is left exactly as it was found.
 */
export interface SettingField {
	/** Dotted path in the file, e.g. `retry.maxRetries`. */
	path: string;
	group: SettingGroup;
	/** Label for the dialog, in the UI's language. */
	label: string;
	/** One line of why, shown under the control. */
	hint?: string;
	kind: SettingKind;
	/** Allowed values for `enum`. */
	options?: string[];
	min?: number;
	max?: number;
	step?: number;
	/** pi ignores this key in a project file; the dialog greys it out there. */
	agentOnly?: boolean;
	/** What the field equals when the file says nothing. */
	default?: unknown;
}

/** A whole `settings.json`, resolved against the descriptors above. */
export interface SettingsSnapshot {
	scope: SettingScope;
	/** Absolute path of the file this snapshot describes. */
	path: string;
	exists: boolean;
	/** Field path → the value in effect (the file's own, or the descriptor's default). */
	values: Record<string, unknown>;
	/** Keys the file holds that the console does not manage, so they are preserved. */
	unknownKeys: string[];
	/** Values in the file that the descriptors reject, with the reason. */
	problems: string[];
	fields: SettingField[];
	schemaUrl: string;
}

/** One MCP server as `mcp.json` declares it. */
export interface McpServerView {
	name: string;
	source: "agent" | "project";
	/** `stdio` when the entry has a command, `http` when it has a URL. */
	transport: "stdio" | "http" | "unknown";
	command?: string;
	url?: string;
	/** False when `extensions` disables `builtin:mcp`, or the project is not trusted. */
	loaded: boolean;
	problems: string[];
}

/** One file of the project's pi configuration, or of the agent directory's prompts. */
export interface ProjectFileView {
	/** File name as pi reads it (`settings.json`, `SYSTEM.md`, …). */
	name: string;
	/** Path relative to where pi looks: `.pi/settings.json`, `prompts/`, … */
	path: string;
	/** Absolute path, for a copy button. */
	absolutePath: string;
	exists: boolean;
	bytes?: number;
	updatedAt?: string;
	/** A directory: `entries` says how many things are in it. */
	entries?: number;
	/** pi skips this file until the project is trusted. */
	protected: boolean;
}

export interface ProjectConfigSnapshot {
	cwd: string;
	/** What `trust.json` says about this directory, walking up to the closest decision. */
	trust: "trusted" | "declined" | "undecided";
	/** Absolute path of the agent directory's `trust.json`. */
	trustFile: string;
	/** The project's `.pi` files. */
	files: ProjectFileView[];
	/** The agent directory's prompt files, which apply in every project. */
	agentFiles: ProjectFileView[];
	mcp: McpServerView[];
	problems: string[];
}

/** Where a skill was found: the agent directory, or the project being worked on. */
export type SkillSource = "agent" | "project";

/**
 * One skill as the console lists it. The description is what pi advertises to the model,
 * which is why an entry without one is worth reporting rather than hiding.
 */
export interface SkillView {
	name: string;
	description: string;
	/** Absolute path of the `SKILL.md` (or the standalone `.md`) this entry came from. */
	path: string;
	source: SkillSource;
	/** True when pi skips it until the project is trusted. */
	protected: boolean;
	bytes: number;
	updatedAt?: string;
	/** Why pi would not load it, in the words of the check that found it. */
	problems: string[];
}

/** One directory the project picker can open: names only, never contents. */
export interface FsEntry {
	name: string;
	/** Absolute path, joined by the bridge so the browser never builds one itself. */
	path: string;
	hidden: boolean;
}

/**
 * A directory listing for 添加项目, produced by the bridge host rather than the browser,
 * because the two may be different machines and only one of them knows its separators.
 */
export interface FsListing {
	/** Absolute path of the directory listed; the operator's home when none was asked for. */
	path: string;
	/** Null at a filesystem root. */
	parent: string | null;
	/** `/` on POSIX, `\` on Windows, as the bridge's path module reports it. */
	separator: string;
	home: string;
	/** Places worth starting from: home, the root, and on Windows one per drive. */
	roots: { label: string; path: string }[];
	entries: FsEntry[];
	/** True when the listing stopped at the entry cap. */
	truncated: boolean;
	/** Directories that exist but could not be read, with the reason. */
	problems: string[];
}
