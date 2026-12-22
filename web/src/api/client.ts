/**
 * The console's API surface: the `ConsoleApi` a transport implements, the bridge transport
 * assembled from its connection core and request table, and the client the app uses.
 *
 * Every call is scoped to one workspace. The bridge keeps a pi process per working
 * directory, so the client only has to say which directory it means.
 *
 * The pieces live next door: `bridge.ts` is the fetch/SSE core, `bridge-requests.ts` the
 * endpoint table, `adaptive-client.ts` the choice between the bridge and the demo.
 */

import { createAdaptiveClient, type ConsoleTransport } from "./transport/adaptive-client.ts";
import { createRequests } from "./transport/bridge-requests.ts";
import { BridgeCore } from "./transport/bridge.ts";
import type {
	AuthState,
	BootstrapPayload,
	BridgeEvent,
	DiffPayload,
	ExtensionResponse,
	FileEntry,
	ImageAttachment,
	MessagePage,
	ModelChoice,
	PiEvent,
	PreflightReport,
	ProjectSessions,
	ProviderInput,
	ProviderProbe,
	ProviderProbeInput,
	ProjectConfigSnapshot,
	ProviderSnapshot,
	QueueMode,
	SessionState,
	FsListing,
	SettingScope,
	SettingsSnapshot,
	SkillView,
	SessionStats,
	ThinkingLevel,
	WorkspaceInfo,
} from "./types.ts";

export interface PromptOptions {
	images?: ImageAttachment[];
	/** Workspace-relative files the bridge reads and appends as `<file>` blocks. */
	files?: string[];
	behavior?: "steer" | "followUp";
}

export interface FileListing {
	files: FileEntry[];
	truncated: boolean;
}

export { UnauthorizedError } from "./errors.ts";
export { normalizeMessages } from "./normalize.ts";
export { createAdaptiveClient, type ConsoleTransport, type DemoTransport } from "./transport/adaptive-client.ts";

export interface ConsoleApi {
	readonly mode: "bridge" | "demo";
	/** Whether this bridge asks for a password, and whether this browser gave it. */
	auth(): Promise<AuthState>;
	login(password: string): Promise<void>;
	logout(): Promise<void>;
	/** Selects the workspace that every later call acts on. */
	setWorkspace(cwd: string | null): void;
	/** Selects the session that every later call acts on; null means the newest one. */
	setSession(sessionFile: string | null): void;
	bootstrap(): Promise<BootstrapPayload>;
	workspaces(): Promise<WorkspaceInfo[]>;
	openWorkspace(path: string): Promise<BootstrapPayload>;
	/** Adds the directory to the sidebar only: no process, no transcript. */
	registerWorkspace(path: string): Promise<WorkspaceInfo[]>;
	closeWorkspace(cwd: string): Promise<WorkspaceInfo[]>;
	forgetWorkspace(cwd: string): Promise<WorkspaceInfo[]>;
	/** Stops the processes of a directory and deletes every session file under it. */
	deleteWorkspace(cwd: string): Promise<{ workspaces: WorkspaceInfo[]; projects: ProjectSessions[] }>;
	/** Starts one session's pi process; the only call that may spawn on a click. */
	openSession(cwd: string, path: string): Promise<BootstrapPayload>;
	 /** Stops every process; conversations stay. */
	stopAll(): Promise<WorkspaceInfo[]>;
	/** One older page of the painted session, read from its file. */
	messagePage(before: number): Promise<MessagePage>;
	/**
	 * The bridge's startup check: what is wrong with this machine and what it changed on
	 * disk. `refresh` runs it again instead of returning the report from startup.
	 */
	preflight(refresh?: boolean): Promise<PreflightReport>;
	/** Diffs of the files a turn touched; `git` tells whether they can be put back. */
	diff(paths: string[]): Promise<DiffPayload>;
	revert(paths: string[]): Promise<void>;
	files(): Promise<FileListing>;
	openFolder(): Promise<void>;
	sessions(): Promise<ProjectSessions[]>;
	prompt(text: string, options?: PromptOptions): Promise<void>;
	abort(): Promise<void>;
	/** Drops every queued steer and follow-up message. */
	clearQueue(): Promise<void>;
	setModel(provider: string, id: string): Promise<ModelChoice>;
	setThinking(level: ThinkingLevel): Promise<void>;
	compact(): Promise<void>;
	/** Runtime switches: they change this session's process and write no file. */
	setAutoCompaction(enabled: boolean): Promise<void>;
	setAutoRetry(enabled: boolean): Promise<void>;
	/** Cancels the retry pi is waiting on, if any. */
	abortRetry(): Promise<void>;
	setSteeringMode(mode: QueueMode): Promise<void>;
	setFollowUpMode(mode: QueueMode): Promise<void>;
	liveState(): Promise<{ state: SessionState; stats: SessionStats }>;
	newSession(): Promise<BootstrapPayload>;
	/**
	 * Copies the conversation up to `offset` into a new session and starts it.
	 *
	 * The turn at `offset` is not copied: forking is the operator's way of asking that
	 * question differently, so the new conversation ends just before it.
	 */
	forkSession(offset: number): Promise<BootstrapPayload>;
	/** Stops one session's pi process; the session file stays. */
	stopSession(path: string): Promise<WorkspaceInfo[]>;
	renameSession(path: string, name: string): Promise<ProjectSessions[]>;
	deleteSession(path: string): Promise<ProjectSessions[]>;
	respondExtension(response: ExtensionResponse): Promise<void>;
	providers(): Promise<ProviderSnapshot>;
	saveProvider(input: ProviderInput): Promise<ProviderSnapshot>;
	probeProvider(input: ProviderProbeInput): Promise<ProviderProbe>;
	syncProviderModels(): Promise<{ changed: boolean }>;
	removeProvider(id: string): Promise<ProviderSnapshot>;
	/** `null` clears the stored key for `provider`. */
	setProviderKey(provider: string, key: string | null): Promise<ProviderSnapshot>;
	/** Removes a stored credential, including an account login. */
	signOutProvider(provider: string): Promise<ProviderSnapshot>;
	/** Restarts pi so it re-reads the config files, then resolves with the reloaded session. */
	reloadModels(): Promise<BootstrapPayload>;
	/** One `settings.json`, resolved against the bridge's field table. */
	settings(scope: SettingScope): Promise<SettingsSnapshot>;
	/** Writes only the changed fields; a `null` value deletes one. */
	saveSettings(scope: SettingScope, patch: Record<string, unknown>): Promise<SettingsSnapshot>;
	/** The project's `.pi` inventory, its MCP servers, and what trust decides about them. */
	projectConfig(): Promise<ProjectConfigSnapshot>;
	/** One configuration file, read-only. */
	projectFile(path: string): Promise<{ path: string; text: string; bytes: number }>;
	/** Every skill pi would advertise here: agent directory, `~/.agents`, project. */
	skills(): Promise<{ skills: SkillView[]; problems: string[] }>;
	/** One skill's instructions, read-only. */
	skill(path: string): Promise<{ path: string; text: string; bytes: number }>;
	/** One directory on the bridge host, for picking a project without typing a path. */
	browse(path: string): Promise<FsListing>;
	/**
	 * Streams pi's session events plus the bridge's own bookkeeping frames. Session
	 * events carry the workspace they came from; the demo transport omits it.
	 */
	subscribe(
		onEvent: (event: PiEvent | BridgeEvent, workspace?: string, session?: string) => void,
		onLink?: (up: boolean) => void,
	): () => void;
}

/**
 * The bridge transport: one connection core holding the workspace, the session and the
 * event stream, plus the request table built against it.
 *
 * The request table is spread in rather than typed out again; the `ConsoleApi` return
 * annotation is where a missing or reshaped member fails the build.
 */
function createBridgeClient(): ConsoleApi {
	const core = new BridgeCore();
	return {
		mode: "bridge",
		...createRequests(core),
		setWorkspace(cwd: string | null): void {
			core.setWorkspace(cwd);
		},
		setSession(sessionFile: string | null): void {
			core.setSession(sessionFile);
		},
		subscribe(onEvent, onLink) {
			return core.subscribe(onEvent, onLink);
		},
	};
}

/** The one client the app uses; it probes the bridge on its first call. */
export const apiClient: ConsoleTransport = createAdaptiveClient(
	createBridgeClient(),
	// Imported on demand: the scripted demo session is large, and a tab that reaches the
	// bridge must not download it.
	() => import("./mock/transport.ts").then((module) => new module.MockClient()),
	// The Pages demo is built with this set: one transport, no bridge probe at all.
	{ demoOnly: import.meta.env.VITE_DEMO_ONLY === "1" },
);
