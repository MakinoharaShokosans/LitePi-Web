/**
 * Everything preflight is allowed to touch: files, directories, the pi binary, the clock and
 * the project list all go through `PreflightDeps`.
 *
 * `REAL_DEPS` is the only place in the check that talks to the operating system; tests pass
 * their own deps so a state worth reporting (an unmounted drive, a corrupt state file) can be
 * produced without a real disk.
 */

import { execFile } from "node:child_process";
import { constants, type Stats } from "node:fs";
import { access, chmod, mkdir, readdir, readFile, rename, rmdir, stat, statfs, writeFile } from "node:fs/promises";
import { promisify } from "node:util";
import { listProjects } from "../sessions/index.ts";
import { readState, writeState, type BridgeState } from "../store.ts";

/** What a path looks like from here. `denied` means "do not touch it": a permission error proves nothing. */
export type Probe = "ok" | "missing" | "denied";

export interface PreflightDeps {
	readFile(path: string): Promise<string>;
	writeFile(path: string, text: string): Promise<void>;
	rename(from: string, to: string): Promise<void>;
	mkdir(path: string): Promise<void>;
	chmod(path: string, mode: number): Promise<void>;
	/** Entry names of a directory, or `null` when it cannot be read. */
	listDir(path: string): Promise<string[] | null>;
	removeDir(path: string): Promise<void>;
	/** `true` when the file exists and is executable. */
	executable(path: string): Promise<boolean>;
	probe(path: string): Promise<Probe>;
	/** Free bytes on the volume holding `path`, or `null` when the platform cannot say. */
	freeBytes(path: string): Promise<number | null>;
	listProjects(agentDir: string): Promise<{ cwd: string; exists: boolean; sessions: { path: string }[] }[]>;
	readState(path: string): Promise<BridgeState>;
	writeState(path: string, state: BridgeState): Promise<void>;
	/** pi's `--version` output, or `null` when the binary would not answer. */
	piVersion(bin: string): Promise<string | null>;
	now(): Date;
	nodeVersion: string;
}

const execFileAsync = promisify(execFile);

async function probe(path: string): Promise<Probe> {
	const info: Stats | Error = await stat(path).catch((error: unknown) =>
		error instanceof Error ? error : new Error(String(error)),
	);
	if (info instanceof Error) {
		const code = (info as NodeJS.ErrnoException).code;
		// `ENOTDIR` after a rename is as gone as `ENOENT`; a permission error is not.
		return code === "ENOENT" || code === "ENOTDIR" ? "missing" : "denied";
	}
	return info.isDirectory() ? "ok" : "missing";
}

async function executable(path: string): Promise<boolean> {
	return access(path, constants.X_OK).then(
		() => true,
		() => false,
	);
}

async function freeBytes(path: string): Promise<number | null> {
	const info = await statfs(path).catch(() => null);
	if (info === null) return null;
	return Number(info.bsize) * Number(info.bavail);
}

async function piVersion(bin: string): Promise<string | null> {
	const run = await execFileAsync(bin, ["--version"], { timeout: 5_000, killSignal: "SIGKILL" }).catch(
		() => null,
	);
	if (run === null) return null;
	const first = run.stdout.split("\n")[0]?.trim() ?? "";
	return first.length > 0 ? first : null;
}

export const REAL_DEPS: PreflightDeps = {
	readFile: (path) => readFile(path, "utf8"),
	writeFile: (path, text) => writeFile(path, text, "utf8"),
	rename: (from, to) => rename(from, to),
	mkdir: async (path) => {
		await mkdir(path, { recursive: true });
	},
	chmod: (path, mode) => chmod(path, mode),
	listDir: (path) => readdir(path).catch(() => null),
	removeDir: (path) => rmdir(path),
	executable,
	probe,
	freeBytes,
	listProjects: (agentDir) => listProjects(agentDir),
	readState,
	writeState,
	piVersion,
	now: () => new Date(),
	nodeVersion: process.versions.node,
};
