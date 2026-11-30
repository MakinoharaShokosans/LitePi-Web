/**
 * The session handlers behind `/api/*`, re-exported from the modules that own each concern:
 * painting a session and the capability cache (`bootstrap`), one conversation's pages and
 * session files (`transcript`), a prompt (`prompt`), the runtime switches (`runtime`), the
 * session lifecycle (`lifecycle`), forks (`fork`) and a turn's files (`files`).
 */
export type { RawModel, RawSessionState } from "./session/state.ts";
export { bootstrap } from "./session/bootstrap.ts";
export { prompt } from "./session/prompt.ts";
export {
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
} from "./session/runtime.ts";
export {
	newSession,
	openSession,
	renameSession,
	stopSession,
	deleteSession,
} from "./session/lifecycle.ts";
export { forkSession } from "./session/fork.ts";
export { messagePage } from "./session/transcript.ts";
export { turnDiff, revertFiles } from "./session/files.ts";
