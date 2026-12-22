/**
 * HTTP handlers behind `/api/*`.
 *
 * Each handler translates one console action into pi RPC commands for one session
 * and returns the JSON body the browser expects. Nothing here holds session state:
 * the pi child process of that session is the single source of truth, and the pool
 * decides which child a request talks to.
 *
 * The handlers live in `./api/`, one module per domain; this module re-exports them so
 * callers keep a single import.
 */

export type { BridgeContext, BridgeRequest } from "../api/context.ts";

export { extensionUi } from "../api/extension.ts";
export { files, browse, openFolder } from "../api/files.ts";
export { preflight } from "../api/preflight.ts";
export {
	providers,
	saveProviderConfig,
	removeProviderConfig,
	saveProviderKeyConfig,
	signOutProviderConfig,
	syncProviderModelsConfig,
	probeProviderConfig,
	reloadModels,
} from "../api/providers.ts";
export {
	bootstrap,
	prompt,
	abort,
	clearQueue,
	setModel,
	setThinking,
	compact,
	setAutoCompaction,
	setAutoRetry,
	abortRetry,
	setSteeringMode,
	setFollowUpMode,
	sessionState,
	newSession,
	renameSession,
	forkSession,
	stopSession,
	deleteSession,
	openSession,
	messagePage,
	turnDiff,
	revertFiles,
} from "../api/session.ts";
export { settings, saveSettings, projectConfig } from "../api/settings.ts";
export { skills, skill, projectFile } from "../api/skills.ts";
export {
	sessions,
	workspaces,
	openWorkspace,
	closeWorkspace,
	forgetWorkspace,
	registerWorkspace,
	deleteWorkspace,
	stopAll,
} from "../api/workspace.ts";
