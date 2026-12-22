/**
 * The console store's one entry: the provider that wires session view state to the bridge,
 * the commands the panels call into it, and the context they read both through.
 *
 * The work lives in the modules beside it — `actions.ts` holds the commands, `effects.ts`
 * the batching, the subscription and the load, and types/turns/events/reducer/queue hold
 * the state itself, so the reducer can be exercised without a renderer.
 */

import { createContext, type ReactNode, useCallback, useContext, useMemo, useReducer, useRef, useState } from "react";
import type { FileListing, PromptOptions } from "../api/client.ts";
import type {
	DiffPayload,
	ExtensionResponse,
	FsListing,
	ModelChoice,
	ProjectConfigSnapshot,
	ProjectSessions,
	ProviderInput,
	ProviderProbe,
	ProviderProbeInput,
	ProviderSnapshot,
	QueueMode,
	SettingScope,
	SettingsSnapshot,
	SkillView,
	ThinkingLevel,
	Turn,
} from "../api/types.ts";
import { type ConsoleActionCells, createConsoleStore } from "./store/actions.ts";
import { useConsoleDispatch, useConsoleEffects } from "./store/effects.ts";
import { consoleReducer } from "./transcript/reducer.ts";
import { initialState, type ConsoleState, type InspectorPanel, type ThinkingDisplayMode } from "./model/types.ts";

// Where the pieces used to be: a call site never has to learn that the reducer or a type
// moved into a module of its own.
export { consoleReducer, MAX_TURNS } from "./transcript/reducer.ts";
export { initialState } from "./model/types.ts";
export type {
	ConnectionStatus,
	ConsoleState,
	InspectorPanel,
	QueueItem,
	SessionFlag,
	ThinkingDisplayMode,
} from "./model/types.ts";

/** Console commands. The provider builds this object once, so its identity never changes. */
export interface ConsoleActions {
	toggleTheme: () => void;
	setThinkingDisplay: (mode: ThinkingDisplayMode) => void;
	setSidebarCollapsed: (collapsed: boolean) => void;
	/**
	 * Opens one panel of the right drawer, switches to it, or closes the drawer with `null`.
	 *
	 * The panel is part of the state rather than of the drawer: two buttons in the top bar
	 * and one in the sidebar all have to say which of them is showing.
	 */
	setInspector: (panel: InspectorPanel | null) => void;
	/** Opens or closes the settings dialog; the same button toggles it. */
	setSettingsOpen: (open: boolean) => void;
	setDraft: (draft: string) => void;
	sendPrompt: (text: string, options?: PromptOptions) => Promise<void>;
	/** Re-sends a prompt as a fresh turn (重新生成 / 重试). */
	resend: (text: string) => Promise<void>;
	abortRun: () => Promise<void>;
	/** Drops every queued steer and follow-up message. */
	clearQueue: () => Promise<void>;
	/** Re-checks the bridge and repaints from it; used by the disconnect banner. */
	reconnect: () => Promise<void>;
	/**
	 * Paints the startup check. Without `refresh` it reuses the report the bridge built while
	 * starting — the one that carries what it changed on disk. `refresh` runs the check again,
	 * which is what the button in the strip does. Errors are swallowed: a bridge that cannot
	 * answer must not break the page it is serving.
	 */
	checkPreflight: (refresh?: boolean) => Promise<void>;
	togglePreflight: () => void;
	dismissPreflight: () => void;
	setModel: (model: ModelChoice) => Promise<void>;
	setThinking: (level: ThinkingLevel) => Promise<void>;
	compact: () => Promise<void>;
	/**
	 * Runtime switches: they change the painted session's process and write no file, so
	 * they apply on the spot and are gone the next time that session's pi starts.
	 */
	setAutoCompaction: (enabled: boolean) => Promise<void>;
	/**
	 * pi answers `get_state` without an auto-retry flag, so this only records what the
	 * console itself set; the dialog shows "未告知" until the operator touches it.
	 */
	setAutoRetry: (enabled: boolean) => Promise<void>;
	/** Cancels the retry pi is waiting on. */
	abortRetry: () => Promise<void>;
	setSteeringMode: (mode: QueueMode) => Promise<void>;
	setFollowUpMode: (mode: QueueMode) => Promise<void>;
	/** Paints an already open workspace; opens it first when it has no pi process yet. */
	activateWorkspace: (cwd: string) => Promise<void>;
	/** Starts a pi process in a new directory and paints it. */
	openWorkspace: (path: string) => Promise<void>;
	/** Stops a workspace's pi process; it stays in the list as a remembered entry. */
	closeWorkspace: (cwd: string) => Promise<void>;
	/** Removes a remembered workspace from the console's list. */
	forgetWorkspace: (cwd: string) => Promise<void>;
	/** The `@` completion list for the active workspace. */
	listFiles: () => Promise<FileListing>;
	openFolder: () => Promise<void>;
	/**
	 * Starts a new conversation in `cwd` (default: the painted project) and paints it.
	 *
	 * The pi process starts with the click, so the model and reasoning menus work before
	 * the first message; an empty session already on screen is reused instead of spawning
	 * a second process and a second file.
	 */
	newSession: (cwd?: string) => Promise<void>;
	/** Stops one session's pi process, leaving its conversation on disk. */
	stopSession: (path: string) => Promise<void>;
	switchSession: (cwd: string, path: string) => Promise<void>;
	renameSession: (cwd: string, path: string, name: string) => Promise<void>;
	deleteSession: (cwd: string, path: string) => Promise<void>;
	respondExtension: (response: ExtensionResponse) => Promise<void>;
	/** One `settings.json`, read on demand: the dialog is the only reader. */
	settings: (scope: SettingScope) => Promise<SettingsSnapshot>;
	/**
	 * Saves the changed fields and marks the config stale: pi reads `settings.json` at
	 * startup, so the painted process keeps the old values until it is reloaded.
	 */
	saveSettings: (scope: SettingScope, patch: Record<string, unknown>) => Promise<SettingsSnapshot>;
	projectConfig: () => Promise<ProjectConfigSnapshot>;
	projectFile: (path: string) => Promise<{ path: string; text: string; bytes: number }>;
	/** The skills pi would advertise in the painted workspace. */
	skills: () => Promise<{ skills: SkillView[]; problems: string[] }>;
	skill: (path: string) => Promise<{ path: string; text: string; bytes: number }>;
	/** A directory on the bridge host; the project picker's only data source. */
	browse: (path: string) => Promise<FsListing>;
	providers: () => Promise<ProviderSnapshot>;
	saveProvider: (input: ProviderInput) => Promise<ProviderSnapshot>;
	probeProvider: (input: ProviderProbeInput) => Promise<ProviderProbe>;
	removeProvider: (id: string) => Promise<ProviderSnapshot>;
	setProviderKey: (provider: string, key: string | null) => Promise<ProviderSnapshot>;
	/** Removes a stored credential, including an account login. */
	signOutProvider: (provider: string) => Promise<ProviderSnapshot>;
	/** Restarts the workspace's pi process so it re-reads `models.json` and `auth.json`. */
	reloadModels: () => Promise<void>;
	dismissExtension: (id: string) => void;
	/** Drops one notification: its own clock ran out, or the reader clicked it away. */
	dismissNotice: (id: string) => void;
	refreshStats: () => Promise<void>;
	refreshSessions: () => Promise<ProjectSessions[]>;

	// --- authentication (#2) ---
	login: (password: string) => Promise<void>;
	logout: () => Promise<void>;

	// --- workspace lifecycle (#4, #7, #23) ---
	/** Adds a directory to the sidebar and starts nothing. */
	registerWorkspace: (path: string) => Promise<void>;
	/** Stops the project's processes and deletes every session file under it. */
	deleteProject: (cwd: string) => Promise<void>;
	/** Stops every process in every project. */
	stopAll: () => Promise<void>;

	// --- session lifecycle (#1, #6, #8, #14, #22) ---
	/** Starts a session's pi process explicitly. */
	openSession: (cwd: string, path: string) => Promise<void>;
	/** Loads one older page of the painted session. */
	loadOlder: () => Promise<void>;
	/**
	 * Forks the painted session at a turn (#10): a new session holds everything before it,
	 * the original stays whole and is renamed, and the turn's question goes back to the
	 * composer to be asked differently.
	 */
	forkAt: (turn: Turn) => Promise<void>;

	// --- the local queue (#11) ---
	queueRemove: (id: string) => void;
	queueUpdate: (id: string, text: string) => void;
	queueClear: () => void;
	/** Sends every queued follow-up, in order, once the turn is over. */
	queueFlush: () => Promise<void>;

	// --- turn review (#13) ---
	loadDiff: (paths: string[]) => Promise<DiffPayload>;
	revert: (paths: string[]) => Promise<void>;

	// --- link recovery (#25) ---
	/** Re-probes the bridge; used by the demo banner and the LINK LOST bar. */
	retryBootstrap: () => Promise<void>;
}

export interface ConsoleContextValue extends ConsoleActions {
	state: ConsoleState;
}

export const ConsoleContext = createContext<ConsoleContextValue | null>(null);

// ---------------------------------------------------------------------------
// Provider
// ---------------------------------------------------------------------------

export function ConsoleProvider({ children }: { children: ReactNode }) {
	const [state, apply] = useReducer(consoleReducer, initialState);
	const { batcher, dispatch } = useConsoleDispatch(apply);
	/** Actions read the latest state through it, which is what keeps their identity stable. */
	const stateRef = useRef(state);
	stateRef.current = state;
	const runningRef = useRef(state.running);
	runningRef.current = state.running;
	/** Set while the local queue is being sent, so two settles cannot send the same item twice. */
	const flushingRef = useRef(false);
	/** Set while pi is being restarted for a pending config, for the same reason. */
	const reloadingRef = useRef(false);
	/** The undelivered checks in flight, so nothing outlives the provider. */
	const sendTimers = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());
	/** Bumped by `reconnect` so the event stream is rebuilt against the new transport. */
	const [linkEpoch, setLinkEpoch] = useState(0);
	const rebuildStream = useCallback(() => setLinkEpoch((epoch) => epoch + 1), []);

	/** The cells a command reads instead of the render it was built in. */
	const cells = useMemo<ConsoleActionCells>(
		() => ({ state: stateRef, running: runningRef, flushing: flushingRef, reloading: reloadingRef, sendTimers }),
		[stateRef, runningRef, flushingRef, reloadingRef, sendTimers],
	);
	const store = useMemo(
		() => createConsoleStore({ dispatch, cells, rebuildStream }),
		[dispatch, cells, rebuildStream],
	);
	useConsoleEffects({ state, dispatch, batcher, linkEpoch, store, sendTimers });

	const value = useMemo<ConsoleContextValue>(() => ({ ...store.actions, state }), [store.actions, state]);

	return <ConsoleContext.Provider value={value}>{children}</ConsoleContext.Provider>;
}

export function useConsole(): ConsoleContextValue {
	const context = useContext(ConsoleContext);
	if (!context) throw new Error("useConsole must be used inside ConsoleProvider");
	return context;
}
