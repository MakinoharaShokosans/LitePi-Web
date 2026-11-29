/**
 * The bridge's own state file: which workspaces the console has open, and which
 * one was last used.
 *
 * It lives under `<agentDir>/litepi-web/` so nothing pi reads or writes is touched.
 * A missing or malformed file is not an error: the bridge starts clean, and the
 * next workspace change rewrites it.
 */

import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

export interface BridgeState {
	/** Absolute paths, in the order the console opened them. */
	workspaces: string[];
	/** Workspace the console was last looking at. */
	active?: string;
	/**
	 * Workspace path → the session file the console painted there last, so a reload or a
	 * restart lands on that session even when a newer one exists on disk.
	 */
	lastSession?: Record<string, string>;
}

/** Keeps only the pairs a workspace key and a session path can use. */
function lastSessionFrom(value: unknown): Record<string, string> | undefined {
	if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
	const pairs = Object.entries(value as Record<string, unknown>).filter(
		(entry): entry is [string, string] =>
			entry[0].length > 0 && typeof entry[1] === "string" && entry[1].length > 0,
	);
	return pairs.length === 0 ? undefined : Object.fromEntries(pairs);
}

const EMPTY: BridgeState = { workspaces: [] };

export async function readState(path: string): Promise<BridgeState> {
	const text = await readFile(path, "utf8").catch(() => null);
	if (text === null) return EMPTY;

	const parsed: unknown = (() => {
		try {
			return JSON.parse(text);
		} catch {
			return null;
		}
	})();
	if (typeof parsed !== "object" || parsed === null) return EMPTY;

	// The file is ours but still parsed input: keep only what the bridge can use.
	const record = parsed as { workspaces?: unknown; active?: unknown; lastSession?: unknown };
	const workspaces = Array.isArray(record.workspaces)
		? record.workspaces.filter((item): item is string => typeof item === "string" && item.length > 0)
		: [];
	const active = typeof record.active === "string" && record.active.length > 0 ? record.active : undefined;
	const lastSession = lastSessionFrom(record.lastSession);
	return {
		workspaces,
		...(active !== undefined ? { active } : {}),
		...(lastSession !== undefined ? { lastSession } : {}),
	};
}

/** Writes the state atomically, so a crash cannot leave a half-written file. */
export async function writeState(path: string, state: BridgeState): Promise<void> {
	await mkdir(dirname(path), { recursive: true });
	const temporary = `${path}.${process.pid}.tmp`;
	await writeFile(temporary, `${JSON.stringify(state, null, 2)}\n`, "utf8");
	await rename(temporary, path);
}
