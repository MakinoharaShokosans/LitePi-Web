/**
 * Browser-side transport: an HTTP/SSE client for the pi bridge, with an
 * in-browser demo transport that takes over when the bridge is not running.
 *
 * Every call is scoped to one workspace. The bridge keeps a pi process per
 * working directory, so the client only has to say which directory it means.
 */

import { UnauthorizedError } from "./errors.ts";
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

/** One id per tab, so another tab can name the session this one started. */
const CLIENT_ID =
	typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
		? crypto.randomUUID()
		: `tab_${Math.random().toString(36).slice(2, 10)}`;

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
	messagePage(before: number, limit: number): Promise<MessagePage>;
	/**
	 * The bridge's startup check: what is wrong with this machine and what it changed on
	 * disk. `refresh` runs it again instead of returning the report from startup.
	 */
	preflight(refresh?: boolean): Promise<PreflightReport>;
	/** Diffs of the files a turn touched; `git` tells whether they can be put back. */
	diff(paths: string[]): Promise<DiffPayload>;
	revert(paths: string[]): Promise<void>;
	files(): Promise<FileListing>;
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
	/** Read-only reachability check against a saved provider's endpoint. */
	probeProvider(provider: string): Promise<ProviderProbe>;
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

/** A helper for the bridge's JSON responses. */
async function fetchJson<T>(path: string, init?: RequestInit): Promise<T> {
	const response = await fetch(path, init);
	if (response.status === 401) throw new UnauthorizedError();
	if (!response.ok) {
		let message = `HTTP ${response.status} on ${path}`;
		try {
			const body = (await response.json()) as { error?: unknown };
			if (typeof body.error === "string" && body.error.length > 0) message = body.error;
		} catch {
			// Non-JSON error body; keep the HTTP status message.
		}
		throw new Error(message);
	}
	return (await response.json()) as T;
}

function postJson<T>(path: string, body: unknown, headers?: Record<string, string>): Promise<T> {
	return fetchJson<T>(path, {
		method: "POST",
		headers: { "Content-Type": "application/json", ...headers },
		body: JSON.stringify(body),
	});
}

class BridgeClient implements ConsoleApi {
	readonly mode = "bridge" as const;
	private cwd: string | null = null;
	private session: string | null = null;

	setWorkspace(cwd: string | null): void {
		this.cwd = cwd;
	}

	setSession(sessionFile: string | null): void {
		this.session = sessionFile;
	}

	/**
	 * The session every call carries. It is a header rather than a body field so the
	 * bridge resolves it in one place, for reads and writes alike.
	 *
	 * Percent-encoded because header values are ISO-8859-1 and a path may be any
	 * Unicode the file system allows.
	 */
	private headers(): Record<string, string> {
		return this.session === null ? {} : { "X-Pi-Session": encodeURIComponent(this.session) };
	}

	/** Appends the active workspace to a GET path. */
	private scoped(path: string): string {
		return this.cwd === null ? path : `${path}?cwd=${encodeURIComponent(this.cwd)}`;
	}

	/** Adds the active workspace to a POST body. */
	private withCwd(body: Record<string, unknown>): Record<string, unknown> {
		return this.cwd === null ? body : { ...body, cwd: this.cwd };
	}

	private get<T>(path: string): Promise<T> {
		return fetchJson<T>(this.scoped(path), { headers: this.headers() });
	}

	private post<T>(path: string, body: Record<string, unknown>): Promise<T> {
		return postJson<T>(path, this.withCwd(body), this.headers());
	}

	async auth(): Promise<AuthState> {
		return fetchJson<AuthState>("/api/auth/status");
	}

	async login(password: string): Promise<void> {
		await postJson<{ ok: true }>("/api/auth", { password });
	}

	async logout(): Promise<void> {
		await postJson<{ ok: true }>("/api/auth/logout", {});
	}

	bootstrap(): Promise<BootstrapPayload> {
		return this.get<BootstrapPayload>("/api/bootstrap");
	}

	async workspaces(): Promise<WorkspaceInfo[]> {
		const data = await this.get<{ workspaces: WorkspaceInfo[] }>("/api/workspaces");
		return data.workspaces;
	}

	async openWorkspace(path: string): Promise<BootstrapPayload> {
		return this.post<BootstrapPayload>("/api/workspace", { path });
	}

	async registerWorkspace(path: string): Promise<WorkspaceInfo[]> {
		const data = await postJson<{ workspaces: WorkspaceInfo[] }>("/api/workspace/register", { path }, this.headers());
		return data.workspaces;
	}

	deleteWorkspace(cwd: string): Promise<{ workspaces: WorkspaceInfo[]; projects: ProjectSessions[] }> {
		return postJson<{ workspaces: WorkspaceInfo[]; projects: ProjectSessions[] }>(
			"/api/workspace/delete",
			{ cwd, path: cwd, confirm: true },
			this.headers(),
		);
	}

	openSession(cwd: string, path: string): Promise<BootstrapPayload> {
		return postJson<BootstrapPayload>("/api/session/open", { cwd, path }, this.headers());
	}

	async stopAll(): Promise<WorkspaceInfo[]> {
		const data = await postJson<{ workspaces: WorkspaceInfo[] }>("/api/workspaces/stop-all", {});
		return data.workspaces;
	}

	messagePage(before: number, limit: number): Promise<MessagePage> {
		return fetchJson<MessagePage>(
			`${this.scoped("/api/messages")}&before=${before}&limit=${limit}`,
			{ headers: this.headers() },
		);
	}

	preflight(refresh?: boolean): Promise<PreflightReport> {
		// Machine-wide rather than workspace-scoped: the report is about this bridge, not a project.
		const path = refresh === true ? "/api/preflight?refresh=1" : "/api/preflight";
		return fetchJson<PreflightReport>(path, { headers: this.headers() });
	}

	diff(paths: string[]): Promise<DiffPayload> {
		return this.post<DiffPayload>("/api/diff", { paths });
	}

	async revert(paths: string[]): Promise<void> {
		await this.post<{ ok: true }>("/api/revert", { paths });
	}

	closeWorkspace(cwd: string): Promise<WorkspaceInfo[]> {
		return postJson<{ workspaces: WorkspaceInfo[] }>("/api/workspace/close", { cwd }, this.headers()).then(
			(data) => data.workspaces,
		);
	}

	forgetWorkspace(cwd: string): Promise<WorkspaceInfo[]> {
		return postJson<{ workspaces: WorkspaceInfo[] }>("/api/workspace/forget", { cwd }, this.headers()).then(
			(data) => data.workspaces,
		);
	}

	files(): Promise<FileListing> {
		return this.get<FileListing>("/api/files");
	}

	sessions(): Promise<ProjectSessions[]> {
		return this.get<{ projects: ProjectSessions[] }>("/api/sessions").then((data) => data.projects);
	}

	async prompt(text: string, options?: PromptOptions): Promise<void> {
		const images = options?.images ?? [];
		const files = options?.files ?? [];
		await this.post<{ ok: true }>(
			"/api/prompt",
			{
				message: text,
				clientId: CLIENT_ID,
				...(options?.behavior !== undefined ? { behavior: options.behavior } : {}),
				...(images.length > 0
					? { images: images.map((image) => ({ data: image.data, mimeType: image.mimeType })) }
					: {}),
				...(files.length > 0 ? { files } : {}),
			},
		);
	}

	async abort(): Promise<void> {
		await this.post<{ ok: true }>("/api/abort", {});
	}

	async clearQueue(): Promise<void> {
		await this.post<{ ok: true }>("/api/queue/clear", {});
	}

	setModel(provider: string, id: string): Promise<ModelChoice> {
		return this.post<ModelChoice>("/api/model", { provider, id });
	}

	async setThinking(level: ThinkingLevel): Promise<void> {
		await this.post<{ ok: true }>("/api/thinking", { level });
	}

	async compact(): Promise<void> {
		await this.post<{ ok: true }>("/api/compact", {});
	}

	async setAutoCompaction(enabled: boolean): Promise<void> {
		await this.post<{ ok: true }>("/api/auto-compaction", { enabled });
	}

	async setAutoRetry(enabled: boolean): Promise<void> {
		await this.post<{ ok: true }>("/api/auto-retry", { enabled });
	}

	async abortRetry(): Promise<void> {
		await this.post<{ ok: true }>("/api/retry/abort", {});
	}

	async setSteeringMode(mode: QueueMode): Promise<void> {
		await this.post<{ ok: true }>("/api/steering-mode", { mode });
	}

	async setFollowUpMode(mode: QueueMode): Promise<void> {
		await this.post<{ ok: true }>("/api/follow-up-mode", { mode });
	}

	/** Scope travels as a query parameter, so the workspace's own `?cwd=` stays intact. */
	settings(scope: SettingScope): Promise<SettingsSnapshot> {
		const params = new URLSearchParams({ scope });
		if (this.cwd !== null) params.set("cwd", this.cwd);
		return fetchJson<SettingsSnapshot>(`/api/settings?${params.toString()}`, { headers: this.headers() });
	}

	saveSettings(scope: SettingScope, patch: Record<string, unknown>): Promise<SettingsSnapshot> {
		return this.post<SettingsSnapshot>("/api/settings", { scope, patch });
	}

	projectConfig(): Promise<ProjectConfigSnapshot> {
		return this.get<ProjectConfigSnapshot>("/api/project-config");
	}

	projectFile(path: string): Promise<{ path: string; text: string; bytes: number }> {
		const params = new URLSearchParams({ path });
		if (this.cwd !== null) params.set("cwd", this.cwd);
		return fetchJson<{ path: string; text: string; bytes: number }>(`/api/project-file?${params.toString()}`, {
			headers: this.headers(),
		});
	}

	skills(): Promise<{ skills: SkillView[]; problems: string[] }> {
		return this.get<{ skills: SkillView[]; problems: string[] }>("/api/skills");
	}

	skill(path: string): Promise<{ path: string; text: string; bytes: number }> {
		const params = new URLSearchParams({ path });
		if (this.cwd !== null) params.set("cwd", this.cwd);
		return fetchJson<{ path: string; text: string; bytes: number }>(`/api/skill?${params.toString()}`, {
			headers: this.headers(),
		});
	}

	browse(path: string): Promise<FsListing> {
		const params = new URLSearchParams();
		if (path !== "") params.set("path", path);
		if (this.cwd !== null) params.set("cwd", this.cwd);
		const query = params.toString();
		return fetchJson<FsListing>(`/api/fs${query === "" ? "" : `?${query}`}`, { headers: this.headers() });
	}

	providers(): Promise<ProviderSnapshot> {
		return this.get<ProviderSnapshot>("/api/providers");
	}

	saveProvider(input: ProviderInput): Promise<ProviderSnapshot> {
		return this.post<ProviderSnapshot>("/api/providers", { ...input });
	}

	removeProvider(id: string): Promise<ProviderSnapshot> {
		return this.post<ProviderSnapshot>("/api/providers/remove", { id });
	}

	probeProvider(provider: string): Promise<ProviderProbe> {
		return this.post<ProviderProbe>("/api/providers/probe", { provider });
	}

	signOutProvider(provider: string): Promise<ProviderSnapshot> {
		return this.post<ProviderSnapshot>("/api/providers/signout", { provider });
	}

	setProviderKey(provider: string, key: string | null): Promise<ProviderSnapshot> {
		return this.post<ProviderSnapshot>("/api/providers/key", key === null ? { provider, clear: true } : { provider, key });
	}

	reloadModels(): Promise<BootstrapPayload> {
		return this.post<BootstrapPayload>("/api/models/reload", {});
	}

	liveState(): Promise<{ state: SessionState; stats: SessionStats }> {
		return this.get<{ state: SessionState; stats: SessionStats }>("/api/state");
	}

	newSession(): Promise<BootstrapPayload> {
		return this.post<BootstrapPayload>("/api/session/new", {});
	}

	forkSession(offset: number): Promise<BootstrapPayload> {
		return this.post<BootstrapPayload>("/api/session/fork", { offset });
	}

	async stopSession(path: string): Promise<WorkspaceInfo[]> {
		const data = await this.post<{ workspaces: WorkspaceInfo[] }>("/api/session/stop", { path });
		return data.workspaces;
	}

	async renameSession(path: string, name: string): Promise<ProjectSessions[]> {
		const data = await this.post<{ projects: ProjectSessions[] }>("/api/session/rename", { path, name });
		return data.projects;
	}

	async deleteSession(path: string): Promise<ProjectSessions[]> {
		const data = await this.post<{ projects: ProjectSessions[] }>("/api/session/delete", { path });
		return data.projects;
	}

	async respondExtension(response: ExtensionResponse): Promise<void> {
		await this.post<{ ok: true }>("/api/extension-ui", { ...response });
	}

	subscribe(
		onEvent: (event: PiEvent | BridgeEvent, workspace?: string, session?: string) => void,
		onLink?: (up: boolean) => void,
	): () => void {
		const source = new EventSource("/api/events");
		// EventSource reconnects by itself; the browser must still say when the link is down.
		source.onopen = () => onLink?.(true);
		source.onerror = () => onLink?.(false);
		source.onmessage = (frame) => {
			try {
				const raw: unknown = JSON.parse(frame.data);
				if (typeof raw !== "object" || raw === null) return;
				const record = raw as { type?: unknown; workspace?: unknown; session?: unknown };
				if (typeof record.type !== "string") return;
				// pi controls the session frames; the bridge adds its own tagged bookkeeping frames.
				const workspace = typeof record.workspace === "string" ? record.workspace : undefined;
				const session = typeof record.session === "string" ? record.session : undefined;
				onEvent(raw as PiEvent | BridgeEvent, workspace, session);
			} catch {
				// A malformed frame is not worth tearing the stream down for.
			}
		};
		return () => source.close();
	}
}

/** The transport members the adaptive client forwards; the rest it implements itself. */
type ForwardedMember = Exclude<keyof ConsoleApi, "mode" | "setWorkspace" | "setSession" | "subscribe">;

/** What the app needs from a transport: the console API plus the ability to re-probe. */
export interface ConsoleTransport extends ConsoleApi {
	/** Forgets the transport choice, so the next call looks for the bridge again. */
	reset(): void;
}

/**
 * The demo transport, or a factory that loads it. The app passes a factory, so the
 * scripted session is a separate chunk that only a bridge-less tab downloads; a test
 * passes the transport it holds and inspects.
 */
export type DemoTransport = ConsoleApi | (() => Promise<ConsoleApi>);

/**
 * Talks to the local bridge when it answers and to the demo transport otherwise. The
 * choice is made by the first call and kept until `reset()`.
 *
 * The transports are parameters so the forwarding can be tested without a server.
 */
export function createAdaptiveClient(bridge: ConsoleApi, demo: DemoTransport): ConsoleTransport {
	let active: ConsoleApi | null = null;
	/** The demo, once loaded. Kept across `reset()` so its scripted state is not rebuilt. */
	let demoTransport: ConsoleApi | null = null;
	/** The in-flight load, so concurrent first calls await one import instead of two. */
	let demoLoad: Promise<ConsoleApi> | null = null;
	/**
	 * Once a tab has talked to a real bridge, it never falls back to the demo: a transcript
	 * that mixes real turns with scripted ones is worse than a visible link error.
	 */
	let everBridge = false;

	const loadDemo = async (): Promise<ConsoleApi> => {
		if (demoTransport === null) {
			demoLoad ??= typeof demo === "function" ? demo() : Promise.resolve(demo);
			demoTransport = await demoLoad;
		}
		return demoTransport;
	};

	/** The bridge answers a cheap GET when it is up; otherwise the demo takes over. */
	const resolve = async (): Promise<ConsoleApi> => {
		if (active !== null) return active;
		try {
			await bridge.workspaces();
			active = bridge;
			everBridge = true;
		} catch (error) {
			// A 401 proves the bridge is there and wants a password: falling back to the demo
			// would hide the login screen behind a convincing transcript of nothing.
			if (error instanceof UnauthorizedError) {
				active = bridge;
				everBridge = true;
				throw error;
			}
			if (everBridge) throw error;
			active = await loadDemo();
		}
		return active;
	};

	/** One forwarding member: resolve the transport, then call the same member on it. */
	const forward = <M extends ForwardedMember>(member: M): ConsoleApi[M] => {
		const call = async (...args: unknown[]): Promise<unknown> => {
			const transport = await resolve();
			// The member is chosen at runtime, so its signature is checked at the call sites
			// of `forward` below, not here.
			const method = transport[member] as (...callArgs: unknown[]) => unknown;
			return method.apply(transport, args);
		};
		return call as ConsoleApi[M];
	};

	return {
		get mode(): "bridge" | "demo" {
			return demoTransport !== null && active === demoTransport ? "demo" : "bridge";
		},
		reset(): void {
			active = null;
		},
		// The bridge keeps the workspace and the session so its calls can target both.
		setWorkspace(cwd: string | null): void {
			bridge.setWorkspace(cwd);
		},
		setSession(sessionFile: string | null): void {
			bridge.setSession(sessionFile);
		},
		subscribe(onEvent, onLink) {
			return (active ?? bridge).subscribe(onEvent, onLink);
		},
		bootstrap: forward("bootstrap"),
		workspaces: forward("workspaces"),
		openWorkspace: forward("openWorkspace"),
		registerWorkspace: forward("registerWorkspace"),
		deleteWorkspace: forward("deleteWorkspace"),
		openSession: forward("openSession"),
		stopAll: forward("stopAll"),
		messagePage: forward("messagePage"),
		preflight: forward("preflight"),
		diff: forward("diff"),
		revert: forward("revert"),
		/**
		 * The password gate answers before a transport is chosen. Probing first would send
		 * `/api/workspaces` into a 401 and leave the console rendering instead of the login page.
		 */
		async auth(): Promise<AuthState> {
			const state = await bridge.auth();
			// A bridge that answered its auth status is the transport this tab talks to.
			active = bridge;
			everBridge = true;
			return state;
		},
		async login(password: string): Promise<void> {
			await bridge.login(password);
			active = bridge;
			everBridge = true;
		},
		async logout(): Promise<void> {
			await bridge.logout();
		},
		closeWorkspace: forward("closeWorkspace"),
		forgetWorkspace: forward("forgetWorkspace"),
		files: forward("files"),
		sessions: forward("sessions"),
		prompt: forward("prompt"),
		abort: forward("abort"),
		setModel: forward("setModel"),
		setThinking: forward("setThinking"),
		compact: forward("compact"),
		setAutoCompaction: forward("setAutoCompaction"),
		setAutoRetry: forward("setAutoRetry"),
		abortRetry: forward("abortRetry"),
		setSteeringMode: forward("setSteeringMode"),
		setFollowUpMode: forward("setFollowUpMode"),
		clearQueue: forward("clearQueue"),
		providers: forward("providers"),
		saveProvider: forward("saveProvider"),
		probeProvider: forward("probeProvider"),
		removeProvider: forward("removeProvider"),
		setProviderKey: forward("setProviderKey"),
		signOutProvider: forward("signOutProvider"),
		reloadModels: forward("reloadModels"),
		settings: forward("settings"),
		saveSettings: forward("saveSettings"),
		projectConfig: forward("projectConfig"),
		projectFile: forward("projectFile"),
		skills: forward("skills"),
		skill: forward("skill"),
		browse: forward("browse"),
		liveState: forward("liveState"),
		newSession: forward("newSession"),
		forkSession: forward("forkSession"),
		stopSession: forward("stopSession"),
		renameSession: forward("renameSession"),
		deleteSession: forward("deleteSession"),
		respondExtension: forward("respondExtension"),
	};
}

/** The one client the app uses; it probes the bridge on its first call. */
export const apiClient: ConsoleTransport = createAdaptiveClient(
	new BridgeClient(),
	// Imported on demand: the scripted demo session is large, and a tab that reaches the
	// bridge must not download it.
	() => import("./mock-transport.ts").then((module) => new module.MockClient()),
);
