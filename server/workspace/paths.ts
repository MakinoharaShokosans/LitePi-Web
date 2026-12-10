/**
 * A workspace path as the bridge receives it from a browser, and what it takes to trust one.
 *
 * Paths arrive in a `?cwd=`, in a JSON body and in a header, so the boundary is here: expand
 * `~`, resolve against the process's cwd, require an existing directory. Everything downstream
 * treats a workspace path as already-validated.
 *
 * These lived in `runtime/session-pool.ts`, which meant four API modules reached into the
 * process pool to normalise a string — a pool that had nothing to do with the answer.
 */

import { stat } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, resolve } from "node:path";
import { HttpError } from "../http/http-error.ts";

export async function isDirectory(path: string): Promise<boolean> {
	const info = await stat(path).catch(() => null);
	return info?.isDirectory() ?? false;
}

/** Expands `~`, requires an existing directory, and returns an absolute path. */
export async function resolveWorkspacePath(input: string): Promise<string> {
	const trimmed = input.trim();
	if (trimmed.length === 0) throw HttpError.badRequest("a directory path is required");
	const expanded = trimmed === "~" || trimmed.startsWith("~/") ? homedir() + trimmed.slice(1) : trimmed;
	const absolute = isAbsolute(expanded) ? resolve(expanded) : resolve(process.cwd(), expanded);
	const info = await stat(absolute).catch(() => null);
	if (info === null) throw HttpError.notFound(`no such directory: ${absolute}`);
	if (!info.isDirectory()) throw HttpError.badRequest(`not a directory: ${absolute}`);
	return absolute;
}
