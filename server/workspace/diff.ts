/**
 * A turn's changed files: the unified diff of each, and whether git can put it back.
 *
 * Everything runs as `git` with an argument array, never a shell string: the paths come
 * from the browser, and a shell would turn a file name into a command. A directory that
 * is not a git work tree is not an error — it simply has no diffs to offer.
 */

import { spawn } from "node:child_process";
import { realpath, stat } from "node:fs/promises";
import { devNull } from "node:os";
import { relative, resolve, sep } from "node:path";
import type { DiffPayload, FileDiff } from "../../shared/types.ts";
import { HttpError } from "../http/http-error.ts";

interface GitResult {
	code: number;
	stdout: string;
	stderr: string;
}

/** One `git -C <cwd> <args...>` run; a spawn failure is reported as a failed command. */
function git(cwd: string, args: string[]): Promise<GitResult> {
	return new Promise((done) => {
		const child = spawn("git", ["-C", cwd, ...args], { stdio: ["ignore", "pipe", "pipe"] });
		let stdout = "";
		let stderr = "";
		let settled = false;
		// A child that cannot be spawned emits `error` and then `close`; only the first counts.
		const finish = (result: GitResult): void => {
			if (settled) return;
			settled = true;
			done(result);
		};
		child.stdout.setEncoding("utf8");
		child.stdout.on("data", (chunk: string) => {
			stdout += chunk;
		});
		child.stderr.setEncoding("utf8");
		child.stderr.on("data", (chunk: string) => {
			stderr += chunk;
		});
		child.on("error", (error: unknown) => finish({ code: -1, stdout, stderr: `${stderr}${String(error)}` }));
		child.on("close", (code) => finish({ code: code ?? -1, stdout, stderr }));
	});
}

/** True when `cwd` is inside a git work tree; a plain directory is not an error. */
async function inWorkTree(cwd: string): Promise<boolean> {
	const result = await git(cwd, ["rev-parse", "--is-inside-work-tree"]);
	return result.code === 0 && result.stdout.trim() === "true";
}

/** True when git tracks the file, which is what makes `git restore` possible. */
async function tracked(cwd: string, path: string): Promise<boolean> {
	const result = await git(cwd, ["ls-files", "--error-unmatch", "--", path]);
	return result.code === 0;
}

/** Insertions and deletions from `git diff --numstat`, which counts binaries as `-`. */
function countsFrom(numstat: string): { insertions: number; deletions: number } {
	const [insertions, deletions] = numstat.trim().split(/\s+/);
	return {
		insertions: Number.parseInt(insertions ?? "", 10) || 0,
		deletions: Number.parseInt(deletions ?? "", 10) || 0,
	};
}

interface FencedFile {
	/** Path to hand to `git`, relative to the workspace root. */
	relative: string;
}

/**
 * The file a request may touch: inside the workspace, with `..` and symlinks out refused.
 *
 * The path comes from the browser, so it is fenced the same way `@file` inlining fences
 * it. A file that no longer exists passes as long as its path stays inside: a turn that
 * deleted a file is exactly the case a revert is for.
 */
async function fencedPath(cwd: string, path: string): Promise<FencedFile> {
	const trimmed = path.trim();
	if (trimmed.length === 0) throw HttpError.badRequest("a file path is required");

	const root = resolve(cwd);
	const absolute = resolve(root, trimmed);
	if (absolute !== root && !absolute.startsWith(`${root}${sep}`)) {
		throw HttpError.refused(`refusing to touch a file outside the workspace: ${trimmed}`);
	}

	if ((await stat(absolute).catch(() => null)) !== null) {
		// A symlink inside the workspace may still point out of it; only its target decides.
		const realRoot = await realpath(root);
		const real = await realpath(absolute);
		if (real !== realRoot && !real.startsWith(`${realRoot}${sep}`)) {
			throw HttpError.refused(`refusing to touch a file outside the workspace: ${trimmed}`);
		}
	}

	const relativePath = relative(root, absolute).split(sep).join("/");
	if (relativePath.length === 0) throw HttpError.badRequest("a file path is required");
	return { relative: relativePath };
}

/** One turn's changes: a diff per path, plus whether git can put it back. */
export async function diffFiles(cwd: string, paths: string[]): Promise<DiffPayload> {
	if (!(await inWorkTree(cwd))) return { git: false, files: [] };

	const files: FileDiff[] = [];
	for (const input of paths) {
		const file = await fencedPath(cwd, input);
		if (!(await tracked(cwd, file.relative))) {
			const info = await stat(resolve(cwd, file.relative));
			if (!info.isFile()) throw HttpError.badRequest(`not a file: ${file.relative}`);
			const diff = await git(cwd, ["diff", "--no-index", "--no-color", "--", devNull, file.relative]);
			if (diff.code !== 0 && diff.code !== 1) throw new Error(`git diff ${file.relative} failed: ${diff.stderr.trim()}`);
			const numstat = await git(cwd, ["diff", "--no-index", "--numstat", "--", devNull, file.relative]);
			if (numstat.code !== 0 && numstat.code !== 1) throw new Error(`git diff ${file.relative} failed: ${numstat.stderr.trim()}`);
			files.push({ path: file.relative, diff: diff.stdout, ...countsFrom(numstat.stdout), revertable: false });
			continue;
		}
		const diff = await git(cwd, ["diff", "--no-color", "--", file.relative]);
		const numstat = await git(cwd, ["diff", "--numstat", "--", file.relative]);
		files.push({
			path: file.relative,
			diff: diff.stdout,
			...countsFrom(numstat.stdout),
			revertable: true,
		});
	}
	return { git: true, files };
}

/**
 * Puts tracked files back to their committed state.
 *
 * Every path is checked before the first restore: a workspace that is not a git work tree,
 * or a file git does not track, is refused with the reason instead of half-restoring the
 * set and leaving the rest of it in place.
 */
export async function restoreFiles(cwd: string, paths: string[]): Promise<void> {
	if (!(await inWorkTree(cwd))) throw HttpError.badRequest(`not a git repository: ${cwd}`);

	const targets: string[] = [];
	for (const input of paths) {
		const file = await fencedPath(cwd, input);
		if (!(await tracked(cwd, file.relative))) {
			throw HttpError.badRequest(`git does not track ${file.relative}: it cannot be restored`);
		}
		targets.push(file.relative);
	}

	for (const target of targets) {
		const result = await git(cwd, ["restore", "--", target]);
		if (result.code !== 0) throw new Error(`git restore ${target} failed: ${result.stderr.trim()}`);
	}
}
