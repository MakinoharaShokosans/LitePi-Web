/**
 * The one way this bridge writes a JSON file it owns: atomically, and owner-only.
 *
 * `models.json`, `auth.json` and `settings.json` all hold API keys or credentials, so "0600
 * and a rename that leaves the old file alone" is a property of the bridge rather than of any
 * one of those files. It used to be two copies — one exported from `providers/config.ts`, one
 * private in `pi/settings.ts` — which meant a fix to the mode or the temp-file suffix could
 * land in one and not the other.
 *
 * A missing file is an empty object, not an error: pi creates these files lazily, and the
 * console must read a fresh agent directory without complaints.
 */

import { chmod, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

/** 0600 on our own writes: these files hold API keys. */
const FILE_MODE = 0o600;
const fileLocks = new Map<string, Promise<void>>();

/** Serializes in-process read/modify/write transactions for one owned JSON file. */
export async function withJsonFileLock<T>(path: string, action: () => Promise<T>): Promise<T> {
	const key = resolve(path);
	const previous = fileLocks.get(key) ?? Promise.resolve();
	let release!: () => void;
	const current = new Promise<void>((resolveLock) => { release = resolveLock; });
	const queued = previous.then(() => current);
	fileLocks.set(key, queued);
	await previous;
	try {
		return await action();
	} finally {
		release();
		if (fileLocks.get(key) === queued) fileLocks.delete(key);
	}
}

/** Reads a JSON object file; a missing file is an empty object, not an error. */
export async function readObject(path: string): Promise<Record<string, unknown>> {
	const text = await readFile(path, "utf8").catch(() => null);
	if (text === null || text.trim().length === 0) return {};
	const parsed: unknown = JSON.parse(text);
	if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
		throw new Error(`${path} is not a JSON object`);
	}
	return parsed as Record<string, unknown>;
}

/** Writes JSON atomically and owner-only; a failed rename leaves the old file alone. */
export async function writeObject(path: string, data: unknown): Promise<void> {
	await mkdir(dirname(path), { recursive: true, mode: 0o700 });
	const temporary = `${path}.${process.pid}.tmp`;
	await writeFile(temporary, `${JSON.stringify(data, null, 2)}\n`, { encoding: "utf8", mode: FILE_MODE });
	await chmod(temporary, FILE_MODE);
	await rename(temporary, path);
}
