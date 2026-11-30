/**
 * What the browser knows about the bridge and the directories it serves: the workspaces with
 * a pi process, their projects and sessions, the file listings the pickers browse, the startup
 * report, and the payload that opens a tab.
 */

import type { ThinkingLevel } from "./common.ts";
import type {
	CommandInfo,
	CompactionRecord,
	LiveSession,
	ModelChoice,
	PiMessage,
	SessionState,
	SessionStats,
	SessionSummary,
} from "./session.ts";

export interface ProjectInfo {
	/** Absolute working directory a session runs in. */
	cwd: string;
	/** Display name: the last path segment. */
	name: string;
}

export interface ProjectSessions extends ProjectInfo {
	/** False when the working directory no longer exists, so it cannot be opened. */
	exists: boolean;
	sessions: SessionSummary[];
}

/**
 * Whether this bridge asks for a password, and whether this browser has given it.
 * `required: false` means the bridge is on loopback with no password configured.
 */
export interface AuthState {
	required: boolean;
	authenticated: boolean;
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
