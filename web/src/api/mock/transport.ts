/**
 * In-browser demo transport: a scripted session so the console renders and streams
 * without a running bridge or model credentials.
 *
 * The fixtures it replays live in `./mock/`: the transcript, the file tree, the settings
 * and provider samples, and the scripted turn. This file is the `ConsoleApi` implementation
 * and the latency simulation around them.
 */

import type { ConsoleApi, PromptOptions } from "../client.ts";
import type {
	AuthState,
	BootstrapPayload,
	DiffPayload,
	ExtensionResponse,
	FileEntry,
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
	FsListing,
	SettingScope,
	SettingsSnapshot,
	SessionState,
	SessionStats,
	SkillView,
	ThinkingLevel,
	WorkspaceInfo,
} from "../types.ts";
import { DEMO_FILES, demoDirectoryListing } from "./files.ts";
import { MODEL, MODELS, THINKING_LEVELS, USAGE } from "./models.ts";
import { DemoProviders } from "./providers.ts";
import { demoDiffPayload, demoPreflightReport } from "./reports.ts";
import { DEMO_COMMANDS, DemoConfig, projectFileSample, skillFile } from "./settings.ts";
import {
	emptyMessagePage,
	history,
	projects,
	renamedSession,
	sessionPaths,
	sessionState,
	statsFor,
	withoutSession,
} from "./transcript.ts";
import { ScriptedTurn } from "./turn.ts";
import { DEMO_CWD, DemoWorkspaces, workspaceName } from "./workspaces.ts";

export class MockClient implements ConsoleApi {
	readonly mode = "demo" as const;
	private readonly listeners = new Set<(event: PiEvent) => void>();
	private scriptedTurn: ScriptedTurn | null = null;
	private readonly demoProviders = new DemoProviders();
	private readonly demoWorkspaces = new DemoWorkspaces();
	private readonly demoConfig = new DemoConfig();
	private messages = history();
	private model = MODEL;
	private thinking: ThinkingLevel = "medium";
	private autoCompaction = true;
	private autoRetry = true;
	private steeringMode: QueueMode = "one-at-a-time";
	private followUpMode: QueueMode = "one-at-a-time";
	private running = false;
	/** Whether the demo's one process has been stopped, so `bootstrap` can say so. */
	private stopped = false;
	private sessionName = "Web 控制台接入";
	private cwd = DEMO_CWD;
	private session: string | null = null;

	setWorkspace(cwd: string | null): void {
		if (cwd !== null) this.cwd = cwd;
	}

	/** The demo keeps one transcript; picking a session only renames the view. */
	setSession(sessionFile: string | null): void {
		if (sessionFile === this.session) return;
		this.session = sessionFile;
		this.stopTurn();
		this.running = false;
		this.sessionName = sessionFile?.includes("77ab90cd") ? "thinking 级别持久化" : "Web 控制台接入";
	}

	workspaces(): Promise<WorkspaceInfo[]> {
		return Promise.resolve(this.demoWorkspaces.all());
	}

	openWorkspace(path: string): Promise<BootstrapPayload> {
		this.demoWorkspaces.opened(path, true);
		this.cwd = path;
		return this.bootstrap();
	}

	closeWorkspace(cwd: string): Promise<WorkspaceInfo[]> {
		return Promise.resolve(this.demoWorkspaces.closed(cwd));
	}

	forgetWorkspace(cwd: string): Promise<WorkspaceInfo[]> {
		return Promise.resolve(this.demoWorkspaces.forgotten(cwd));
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
		return Promise.resolve(this.demoWorkspaces.opened(path, false));
	}

	deleteWorkspace(cwd: string): Promise<{ workspaces: WorkspaceInfo[]; projects: ProjectSessions[] }> {
		const workspaces = this.demoWorkspaces.forgotten(cwd);
		const remaining = projects(this.messages).filter((project) => project.cwd !== cwd);
		return Promise.resolve({ workspaces, projects: remaining });
	}

	openSession(cwd: string, path: string): Promise<BootstrapPayload> {
		this.cwd = cwd;
		this.session = path;
		this.stopped = false;
		return this.bootstrap();
	}

	stopAll(): Promise<WorkspaceInfo[]> {
		this.stopTurn();
		this.running = false;
		this.stopped = true;
		return Promise.resolve(this.demoWorkspaces.stopped());
	}

	messagePage(_before: number): Promise<MessagePage> {
		return Promise.resolve(emptyMessagePage());
	}

	preflight(_refresh?: boolean): Promise<PreflightReport> {
		return Promise.resolve(demoPreflightReport());
	}

	diff(paths: string[]): Promise<DiffPayload> {
		return Promise.resolve(demoDiffPayload(paths));
	}

	revert(_paths: string[]): Promise<void> {
		return Promise.resolve();
	}

	openFolder(): Promise<void> {
		return Promise.reject(new Error("演示模式无法打开系统文件管理器"));
	}

	files(): Promise<{ files: FileEntry[]; truncated: boolean }> {
		return Promise.resolve({ files: DEMO_FILES, truncated: false });
	}

	bootstrap(): Promise<BootstrapPayload> {
		const projectsList = projects(this.messages);
		return Promise.resolve({
			project: { cwd: this.cwd, name: workspaceName(this.cwd) },
			workspaces: this.demoWorkspaces.all(),
			projects: projectsList,
			// A stopped demo session paints the same state the bridge would answer for a session
			// whose process is gone: hardcoding "running" hid the whole stopped branch.
			process: this.stopped ? "stopped" : "running",
			state: this.sessionState(),
			models: MODELS,
			thinkingLevels: THINKING_LEVELS,
			commands: DEMO_COMMANDS,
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
		this.stopTurn();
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
		return Promise.resolve(renamedSession(projects(this.messages), path, name));
	}

	stopSession(_path: string): Promise<WorkspaceInfo[]> {
		return Promise.resolve(this.demoWorkspaces.idle());
	}

	deleteSession(path: string): Promise<ProjectSessions[]> {
		return Promise.resolve(withoutSession(projects(this.messages), path));
	}

	respondExtension(_response: ExtensionResponse): Promise<void> {
		return Promise.resolve();
	}

	/** Demo settings are in-memory only; nothing is written to disk. */
	async settings(scope: SettingScope): Promise<SettingsSnapshot> {
		return this.demoConfig.settings(scope, this.thinking);
	}

	async saveSettings(scope: SettingScope, patch: Record<string, unknown>): Promise<SettingsSnapshot> {
		return this.demoConfig.save(scope, this.thinking, patch);
	}

	async projectConfig(): Promise<ProjectConfigSnapshot> {
		return this.demoConfig.projectConfig(this.cwd);
	}

	async skills(): Promise<{ skills: SkillView[]; problems: string[] }> {
		return this.demoConfig.skills();
	}

	browse(path: string): Promise<FsListing> {
		return demoDirectoryListing(path);
	}

	skill(path: string): Promise<{ path: string; text: string; bytes: number }> {
		return Promise.resolve(skillFile(path));
	}

	projectFile(path: string): Promise<{ path: string; text: string; bytes: number }> {
		return Promise.resolve(projectFileSample(path));
	}

	providers(): Promise<ProviderSnapshot> {
		return Promise.resolve(this.demoProviders.snapshot());
	}

	saveProvider(input: ProviderInput): Promise<ProviderSnapshot> {
		return Promise.resolve(this.demoProviders.save(input));
	}

	syncProviderModels(): Promise<{ changed: boolean }> {
		return Promise.resolve({ changed: false });
	}

	probeProvider(input: ProviderProbeInput): Promise<ProviderProbe> {
		return Promise.resolve(this.demoProviders.probe(input.provider));
	}

	removeProvider(id: string): Promise<ProviderSnapshot> {
		return Promise.resolve(this.demoProviders.remove(id));
	}

	setProviderKey(provider: string, key: string | null): Promise<ProviderSnapshot> {
		return Promise.resolve(this.demoProviders.setKey(provider, key));
	}

	signOutProvider(provider: string): Promise<ProviderSnapshot> {
		return Promise.resolve(this.demoProviders.signOut(provider));
	}

	reloadModels(): Promise<BootstrapPayload> {
		return this.bootstrap();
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
		return Promise.resolve({ state: this.sessionState(), stats: statsFor(this.messages) });
	}

	/** The state `bootstrap` and `liveState` both report: the demo keeps one session. */
	private sessionState(): SessionState {
		return sessionState({
			sessionFile: this.session,
			sessionName: this.sessionName,
			model: this.model,
			thinkingLevel: this.thinking,
			isStreaming: this.running,
			autoCompaction: this.autoCompaction,
			autoRetry: this.autoRetry,
			steeringMode: this.steeringMode,
			followUpMode: this.followUpMode,
			messageCount: this.messages.length,
		});
	}

	prompt(text: string, _options?: PromptOptions): Promise<void> {
		this.stopTurn();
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

		this.scriptedTurn = new ScriptedTurn({
			emit: (event) => this.emit(event),
			append: (message) => {
				this.messages = [...this.messages, message];
			},
			settle: () => {
				this.running = false;
			},
		});
		this.scriptedTurn.start();
		return Promise.resolve();
	}

	abort(): Promise<void> {
		this.stopTurn();
		this.running = false;
		this.emit({ type: "agent_end", messages: [], willRetry: false });
		this.emit({ type: "agent_settled", aborted: true });
		return Promise.resolve();
	}

	private emit(event: PiEvent): void {
		for (const listener of [...this.listeners]) listener(event);
	}

	/** Stops the scripted turn that is still playing, if any. */
	private stopTurn(): void {
		this.scriptedTurn?.stop();
		this.scriptedTurn = null;
	}
}