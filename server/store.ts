/**
 * The bridge's own state file: which workspaces the console has open, and which
 * one was last used.
 *
 * It lives under `<agentDir>/pi-web/` so nothing pi reads or writes is touched.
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
	const record = parsed as { workspaces?: unknown; active?: unknown };
	const workspaces = Array.isArray(record.workspaces)
		? record.workspaces.filter((item): item is string => typeof item === "string" && item.length > 0)
		: [];
	const active = typeof record.active === "string" && record.active.length > 0 ? record.active : undefined;
	return { workspaces, ...(active !== undefined ? { active } : {}) };
}

/** Writes the state atomically, so a crash cannot leave a half-written file. */
export async function writeState(path: string, state: BridgeState): Promise<void> {
	await mkdir(dirname(path), { recursive: true });
	const temporary = `${path}.${process.pid}.tmp`;
	await writeFile(temporary, `${JSON.stringify(state, null, 2)}\n`, "utf8");
	await rename(temporary, path);
}
