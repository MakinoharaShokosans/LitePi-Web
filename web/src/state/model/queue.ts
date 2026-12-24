/**
 * What the browser remembers between paints: the session a workspace was last painted at,
 * and the prompts still waiting for a turn to end (#11).
 *
 * Both are localStorage keys with a hand-editable value, so every read validates and every
 * failure — private mode, a full quota — degrades to memory instead of to an error page.
 */

import type { ProjectSessions, WorkspaceInfo } from "../../api/types.ts";
import type { QueueItem } from "./types.ts";

/** Local memory of the session each workspace was last painted at. */
const LAST_SESSION_KEY = "litepi:last-session";

function readLastSessions(): Record<string, string> {
	try {
		const raw = globalThis.localStorage?.getItem(LAST_SESSION_KEY);
		const parsed: unknown = raw === null || raw === undefined ? null : JSON.parse(raw);
		if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return {};
		const kept: Record<string, string> = {};
		for (const [cwd, path] of Object.entries(parsed as Record<string, unknown>)) {
			if (typeof path === "string") kept[cwd] = path;
		}
		return kept;
	} catch {
		return {};
	}
}

export function writeLastSession(cwd: string, path: string): void {
	try {
		const all = readLastSessions();
		if (all[cwd] === path) return;
		globalThis.localStorage?.setItem(LAST_SESSION_KEY, JSON.stringify({ ...all, [cwd]: path }));
	} catch {
		// Private mode and a full quota are not worth failing a paint over.
	}
}

/**
 * The remembered session of `cwd`, only while it still exists: a path nobody lists any
 * more would make pi adopt it as a brand-new empty session.
 */
export function lastSessionOf(cwd: string, projects: ProjectSessions[], workspaces: WorkspaceInfo[]): string | null {
	const remembered = readLastSessions()[cwd];
	if (remembered === undefined) return null;
	const listed =
		projects.some((project) => project.sessions.some((session) => session.path === remembered)) ||
		workspaces.some((workspace) => workspace.sessions.some((session) => session.path === remembered));
	return listed ? remembered : null;
}

// ---------------------------------------------------------------------------
// The local queue (#11)
// ---------------------------------------------------------------------------

/** Prompts waiting for a turn to end, kept per session so a refresh or a stopped process keeps them. */
const LOCAL_QUEUE_PREFIX = "litepi:queue:";

function queueKey(sessionFile: string): string {
	return `${LOCAL_QUEUE_PREFIX}${sessionFile}`;
}

function isQueueItem(value: unknown): value is QueueItem {
	if (typeof value !== "object" || value === null) return false;
	const item = value as { id?: unknown; text?: unknown; mode?: unknown; at?: unknown; images?: unknown; files?: unknown };
	const images = item.images === undefined || Array.isArray(item.images) ? item.images : null;
	const files = item.files === undefined || (Array.isArray(item.files) && item.files.every((file) => typeof file === "string")) ? item.files : null;
	return (
		typeof item.id === "string" &&
		typeof item.text === "string" &&
		(item.mode === "steer" || item.mode === "followUp") &&
		typeof item.at === "number" &&
		images !== null &&
		files !== null
	);
}

export function readLocalQueue(sessionFile: string | null): QueueItem[] {
	if (sessionFile === null) return [];
	try {
		const raw = globalThis.localStorage?.getItem(queueKey(sessionFile));
		if (raw === null || raw === undefined) return [];
		const parsed: unknown = JSON.parse(raw);
		return Array.isArray(parsed) ? parsed.filter(isQueueItem) : [];
	} catch {
		// Private mode and a hand-edited value are not worth failing a paint over.
		return [];
	}
}

export function writeLocalQueue(sessionFile: string | null, items: QueueItem[]): void {
	if (sessionFile === null) return;
	try {
		const key = queueKey(sessionFile);
		if (items.length === 0) globalThis.localStorage?.removeItem(key);
		else globalThis.localStorage?.setItem(key, JSON.stringify(items));
	} catch {
		// Same: without storage the queue still lives in memory.
	}
}

export function newQueueItem(
	text: string,
	mode: QueueItem["mode"],
	options: Pick<QueueItem, "images" | "files"> = {},
): QueueItem {
	const id =
		typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
			? crypto.randomUUID()
			: `queue_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
	return {
		id,
		text,
		mode,
		at: Date.now(),
		...(options.images !== undefined && options.images.length > 0 ? { images: options.images } : {}),
		...(options.files !== undefined && options.files.length > 0 ? { files: options.files } : {}),
	};
}
