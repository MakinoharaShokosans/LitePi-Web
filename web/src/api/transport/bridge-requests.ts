/**
 * The bridge's request table: one method per endpoint, each a thin call through the
 * transport core. They are built by a factory against `RequestCore` rather than written as
 * class members, so every URL the browser sends is listed in one file.
 *
 * `BridgeRequests` is the whole set, spelled out: a member that is missing, or that drifts
 * from `ConsoleApi` in `client.ts`, fails the build where the client assembles them. The
 * comment there says what each call means; this file says what it sends.
 */

import { fetchJson, postJson, type RequestCore } from "./bridge.ts";
import type { FileListing, PromptOptions } from "../client.ts";
import type {
	AuthState,
	BootstrapPayload,
	DiffPayload,
	ExtensionResponse,
	FsListing,
	MessagePage,
	ModelChoice,
	PreflightReport,
	ProjectConfigSnapshot,
	ProjectSessions,
	ProviderInput,
	ProviderProbe,
	ProviderProbeInput,
	ProviderSnapshot,
	QueueMode,
	SessionState,
	SessionStats,
	SettingScope,
	SettingsSnapshot,
	SkillView,
	ThinkingLevel,
	WorkspaceInfo,
} from "../types.ts";

/** One id per tab, so another tab can name the session this one started. */
const CLIENT_ID =
	typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
		? crypto.randomUUID()
		: `tab_${Math.random().toString(36).slice(2, 10)}`;

/** Every console request: the calls themselves, without the transport plumbing around them. */
export interface BridgeRequests {
	auth(): Promise<AuthState>;
	login(password: string): Promise<void>;
	logout(): Promise<void>;
	bootstrap(): Promise<BootstrapPayload>;
	workspaces(): Promise<WorkspaceInfo[]>;
	openWorkspace(path: string): Promise<BootstrapPayload>;
	registerWorkspace(path: string): Promise<WorkspaceInfo[]>;
	closeWorkspace(cwd: string): Promise<WorkspaceInfo[]>;
	forgetWorkspace(cwd: string): Promise<WorkspaceInfo[]>;
	deleteWorkspace(cwd: string): Promise<{ workspaces: WorkspaceInfo[]; projects: ProjectSessions[] }>;
	openSession(cwd: string, path: string): Promise<BootstrapPayload>;
	stopAll(): Promise<WorkspaceInfo[]>;
	messagePage(before: number): Promise<MessagePage>;
	preflight(refresh?: boolean): Promise<PreflightReport>;
	diff(paths: string[]): Promise<DiffPayload>;
	revert(paths: string[]): Promise<void>;
	files(): Promise<FileListing>;
	openFolder(): Promise<void>;
	sessions(): Promise<ProjectSessions[]>;
	prompt(text: string, options?: PromptOptions): Promise<void>;
	abort(): Promise<void>;
	clearQueue(): Promise<void>;
	setModel(provider: string, id: string): Promise<ModelChoice>;
	setThinking(level: ThinkingLevel): Promise<void>;
	compact(): Promise<void>;
	setAutoCompaction(enabled: boolean): Promise<void>;
	setAutoRetry(enabled: boolean): Promise<void>;
	abortRetry(): Promise<void>;
	setSteeringMode(mode: QueueMode): Promise<void>;
	setFollowUpMode(mode: QueueMode): Promise<void>;
	liveState(): Promise<{ state: SessionState; stats: SessionStats }>;
	newSession(): Promise<BootstrapPayload>;
	forkSession(offset: number): Promise<BootstrapPayload>;
	stopSession(path: string): Promise<WorkspaceInfo[]>;
	renameSession(path: string, name: string): Promise<ProjectSessions[]>;
	deleteSession(path: string): Promise<ProjectSessions[]>;
	respondExtension(response: ExtensionResponse): Promise<void>;
	providers(): Promise<ProviderSnapshot>;
	saveProvider(input: ProviderInput): Promise<ProviderSnapshot>;
	probeProvider(input: ProviderProbeInput): Promise<ProviderProbe>;
	syncProviderModels(): Promise<{ changed: boolean }>;
	removeProvider(id: string): Promise<ProviderSnapshot>;
	setProviderKey(provider: string, key: string | null): Promise<ProviderSnapshot>;
	signOutProvider(provider: string): Promise<ProviderSnapshot>;
	reloadModels(): Promise<BootstrapPayload>;
	settings(scope: SettingScope): Promise<SettingsSnapshot>;
	saveSettings(scope: SettingScope, patch: Record<string, unknown>): Promise<SettingsSnapshot>;
	projectConfig(): Promise<ProjectConfigSnapshot>;
	projectFile(path: string): Promise<{ path: string; text: string; bytes: number }>;
	skills(): Promise<{ skills: SkillView[]; problems: string[] }>;
	skill(path: string): Promise<{ path: string; text: string; bytes: number }>;
	browse(path: string): Promise<FsListing>;
}

/** The requests of one bridge connection, each scoped to the core's workspace and session. */
export function createRequests(core: RequestCore): BridgeRequests {
	return {
		async auth(): Promise<AuthState> {
			return fetchJson<AuthState>("/api/auth/status");
		},

		async login(password: string): Promise<void> {
			await postJson<{ ok: true }>("/api/auth", { password });
		},

		async logout(): Promise<void> {
			await postJson<{ ok: true }>("/api/auth/logout", {});
		},

		bootstrap(): Promise<BootstrapPayload> {
			return core.get<BootstrapPayload>("/api/bootstrap");
		},

		async workspaces(): Promise<WorkspaceInfo[]> {
			const data = await core.get<{ workspaces: WorkspaceInfo[] }>("/api/workspaces");
			return data.workspaces;
		},

		async openWorkspace(path: string): Promise<BootstrapPayload> {
			return core.post<BootstrapPayload>("/api/workspace", { path });
		},

		async registerWorkspace(path: string): Promise<WorkspaceInfo[]> {
			const data = await postJson<{ workspaces: WorkspaceInfo[] }>(
				"/api/workspace/register",
				{ path },
				core.headers(),
			);
			return data.workspaces;
		},

		deleteWorkspace(cwd: string): Promise<{ workspaces: WorkspaceInfo[]; projects: ProjectSessions[] }> {
			return postJson<{ workspaces: WorkspaceInfo[]; projects: ProjectSessions[] }>(
				"/api/workspace/delete",
				{ cwd, path: cwd, confirm: true },
				core.headers(),
			);
		},

		openSession(cwd: string, path: string): Promise<BootstrapPayload> {
			return postJson<BootstrapPayload>("/api/session/open", { cwd, path }, core.headers());
		},

		async stopAll(): Promise<WorkspaceInfo[]> {
			const data = await postJson<{ workspaces: WorkspaceInfo[] }>("/api/workspaces/stop-all", {});
			return data.workspaces;
		},

		messagePage(before: number): Promise<MessagePage> {
			// The query belongs to the path, so `scoped` adds the workspace after it whatever the
			// selection is: no workspace must still mean `/api/messages?before=30`.
			return fetchJson<MessagePage>(core.scoped(`/api/messages?before=${before}`), {
				headers: core.headers(),
			});
		},

		preflight(refresh?: boolean): Promise<PreflightReport> {
			// Machine-wide rather than workspace-scoped: the report is about this bridge, not a project.
			const path = refresh === true ? "/api/preflight?refresh=1" : "/api/preflight";
			return fetchJson<PreflightReport>(path, { headers: core.headers() });
		},

		diff(paths: string[]): Promise<DiffPayload> {
			return core.post<DiffPayload>("/api/diff", { paths });
		},

		async revert(paths: string[]): Promise<void> {
			await core.post<{ ok: true }>("/api/revert", { paths });
		},

		closeWorkspace(cwd: string): Promise<WorkspaceInfo[]> {
			return postJson<{ workspaces: WorkspaceInfo[] }>("/api/workspace/close", { cwd }, core.headers()).then(
				(data) => data.workspaces,
			);
		},

		forgetWorkspace(cwd: string): Promise<WorkspaceInfo[]> {
			return postJson<{ workspaces: WorkspaceInfo[] }>("/api/workspace/forget", { cwd }, core.headers()).then(
				(data) => data.workspaces,
			);
		},

		files(): Promise<FileListing> {
			return core.get<FileListing>("/api/files");
		},

		async openFolder(): Promise<void> {
			await core.post<{ ok: true }>("/api/fs/open", {});
		},

		sessions(): Promise<ProjectSessions[]> {
			return core.get<{ projects: ProjectSessions[] }>("/api/sessions").then((data) => data.projects);
		},

		async prompt(text: string, options?: PromptOptions): Promise<void> {
			const images = options?.images ?? [];
			const files = options?.files ?? [];
			await core.post<{ ok: true }>("/api/prompt", {
				message: text,
				clientId: CLIENT_ID,
				...(options?.behavior !== undefined ? { behavior: options.behavior } : {}),
				...(images.length > 0
					? { images: images.map((image) => ({ data: image.data, mimeType: image.mimeType })) }
					: {}),
				...(files.length > 0 ? { files } : {}),
			});
		},

		async abort(): Promise<void> {
			await core.post<{ ok: true }>("/api/abort", {});
		},

		async clearQueue(): Promise<void> {
			await core.post<{ ok: true }>("/api/queue/clear", {});
		},

		setModel(provider: string, id: string): Promise<ModelChoice> {
			return core.post<ModelChoice>("/api/model", { provider, id });
		},

		async setThinking(level: ThinkingLevel): Promise<void> {
			await core.post<{ ok: true }>("/api/thinking", { level });
		},

		async compact(): Promise<void> {
			await core.post<{ ok: true }>("/api/compact", {});
		},

		async setAutoCompaction(enabled: boolean): Promise<void> {
			await core.post<{ ok: true }>("/api/auto-compaction", { enabled });
		},

		async setAutoRetry(enabled: boolean): Promise<void> {
			await core.post<{ ok: true }>("/api/auto-retry", { enabled });
		},

		async abortRetry(): Promise<void> {
			await core.post<{ ok: true }>("/api/retry/abort", {});
		},

		async setSteeringMode(mode: QueueMode): Promise<void> {
			await core.post<{ ok: true }>("/api/steering-mode", { mode });
		},

		async setFollowUpMode(mode: QueueMode): Promise<void> {
			await core.post<{ ok: true }>("/api/follow-up-mode", { mode });
		},

		/** Scope travels as a query parameter, so the workspace's own `?cwd=` stays intact. */
		settings(scope: SettingScope): Promise<SettingsSnapshot> {
			const params = new URLSearchParams({ scope });
			const cwd = core.workspace;
			if (cwd !== null) params.set("cwd", cwd);
			return fetchJson<SettingsSnapshot>(`/api/settings?${params.toString()}`, { headers: core.headers() });
		},

		saveSettings(scope: SettingScope, patch: Record<string, unknown>): Promise<SettingsSnapshot> {
			return core.post<SettingsSnapshot>("/api/settings", { scope, patch });
		},

		projectConfig(): Promise<ProjectConfigSnapshot> {
			return core.get<ProjectConfigSnapshot>("/api/project-config");
		},

		projectFile(path: string): Promise<{ path: string; text: string; bytes: number }> {
			const params = new URLSearchParams({ path });
			const cwd = core.workspace;
			if (cwd !== null) params.set("cwd", cwd);
			return fetchJson<{ path: string; text: string; bytes: number }>(
				`/api/project-file?${params.toString()}`,
				{ headers: core.headers() },
			);
		},

		skills(): Promise<{ skills: SkillView[]; problems: string[] }> {
			return core.get<{ skills: SkillView[]; problems: string[] }>("/api/skills");
		},

		skill(path: string): Promise<{ path: string; text: string; bytes: number }> {
			const params = new URLSearchParams({ path });
			const cwd = core.workspace;
			if (cwd !== null) params.set("cwd", cwd);
			return fetchJson<{ path: string; text: string; bytes: number }>(`/api/skill?${params.toString()}`, {
				headers: core.headers(),
			});
		},

		browse(path: string): Promise<FsListing> {
			const params = new URLSearchParams();
			if (path !== "") params.set("path", path);
			const cwd = core.workspace;
			if (cwd !== null) params.set("cwd", cwd);
			const query = params.toString();
			return fetchJson<FsListing>(`/api/fs${query === "" ? "" : `?${query}`}`, { headers: core.headers() });
		},

		providers(): Promise<ProviderSnapshot> {
			return core.get<ProviderSnapshot>("/api/providers");
		},

		saveProvider(input: ProviderInput): Promise<ProviderSnapshot> {
			return core.post<ProviderSnapshot>("/api/providers", { ...input });
		},

		removeProvider(id: string): Promise<ProviderSnapshot> {
			return core.post<ProviderSnapshot>("/api/providers/remove", { id });
		},

		syncProviderModels(): Promise<{ changed: boolean }> {
			return core.post<{ changed: boolean }>("/api/providers/sync-models", {});
		},

		probeProvider(input: ProviderProbeInput): Promise<ProviderProbe> {
			return core.post<ProviderProbe>("/api/providers/probe", { ...input });
		},

		signOutProvider(provider: string): Promise<ProviderSnapshot> {
			return core.post<ProviderSnapshot>("/api/providers/signout", { provider });
		},

		setProviderKey(provider: string, key: string | null): Promise<ProviderSnapshot> {
			return core.post<ProviderSnapshot>(
				"/api/providers/key",
				key === null ? { provider, clear: true } : { provider, key },
			);
		},

		reloadModels(): Promise<BootstrapPayload> {
			return core.post<BootstrapPayload>("/api/models/reload", {});
		},

		liveState(): Promise<{ state: SessionState; stats: SessionStats }> {
			return core.get<{ state: SessionState; stats: SessionStats }>("/api/state");
		},

		newSession(): Promise<BootstrapPayload> {
			return core.post<BootstrapPayload>("/api/session/new", {});
		},

		forkSession(offset: number): Promise<BootstrapPayload> {
			return core.post<BootstrapPayload>("/api/session/fork", { offset });
		},

		async stopSession(path: string): Promise<WorkspaceInfo[]> {
			const data = await core.post<{ workspaces: WorkspaceInfo[] }>("/api/session/stop", { path });
			return data.workspaces;
		},

		async renameSession(path: string, name: string): Promise<ProjectSessions[]> {
			const data = await core.post<{ projects: ProjectSessions[] }>("/api/session/rename", { path, name });
			return data.projects;
		},

		async deleteSession(path: string): Promise<ProjectSessions[]> {
			const data = await core.post<{ projects: ProjectSessions[] }>("/api/session/delete", { path });
			return data.projects;
		},

		async respondExtension(response: ExtensionResponse): Promise<void> {
			await core.post<{ ok: true }>("/api/extension-ui", { ...response });
		},
	};
}
