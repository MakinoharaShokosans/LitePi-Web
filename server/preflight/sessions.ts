/**
 * Projects in pi's session tree, and the housekeeping a prune leaves behind: moving the
 * session files of a dead project into the trash, and removing session folders that nothing
 * is left in.
 *
 * The tree is where the sidebar comes from, so it is checked separately from the state file:
 * a project pi created from a terminal can be a dead row the state file never remembered.
 */

import { basename, dirname, join } from "node:path";
import type { BridgeConfig } from "../config.ts";
import type { PreflightDeps } from "./deps.ts";
import type { Draft } from "./draft.ts";
import { stamp } from "./stamp.ts";

const TRASH_DIR = "trash";

/**
 * Projects the session tree still lists whose directory is gone.
 *
 * `listProjects` reports `exists` from an `access` call, which answers "no" for a permission
 * error as well, so every unreachable project is probed again here: only a proven `ENOENT`
 * whose parent still exists counts as deleted, and the rest are reported the way an unmounted
 * drive is.
 */
export async function checkSessionTree(
	config: BridgeConfig,
	deps: PreflightDeps,
	draft: Draft,
): Promise<string[]> {
	const projects = await deps.listProjects(config.agentDir).catch(() => []);
	const deleted: string[] = [];
	let listed = 0;
	for (const project of projects) {
		if (project.sessions.length === 0) continue;
		listed += 1;
		const here = await deps.probe(project.cwd);
		if (here === "ok") continue;
		const parent = here === "denied" ? "denied" : await deps.probe(dirname(project.cwd));
		if (parent === "ok") {
			deleted.push(project.cwd);
			continue;
		}
		if (draft.unmounted.includes(project.cwd)) continue;
		draft.unmounted.push(project.cwd);
		draft.checks.push({
			id: "workspace.unmounted",
			level: "warn",
			title: `cannot reach ${project.cwd}`,
			detail: "its parent directory is gone too, so it looks unmounted rather than deleted; nothing was changed",
		});
	}
	if (listed > 0) {
		draft.checks.push({
			id: "sessions.projects",
			level: "ok",
			title: `${listed} project${listed === 1 ? "" : "s"} in the session tree`,
		});
	}
	return deleted;
}

/**
 * Moves the session files of pruned projects out of pi's session tree.
 *
 * The console lists projects from that tree, not from the state file, so dropping the
 * entry alone would leave a row that cannot be opened. Moving (not deleting) also keeps
 * the only irreplaceable thing in this app: the transcripts.
 */
export async function trashProjects(
	config: BridgeConfig,
	deps: PreflightDeps,
	pruned: string[],
	draft: Draft,
	apply: boolean,
): Promise<void> {
	const projects = await deps.listProjects(config.agentDir).catch(() => []);
	const wanted = new Set(pruned);
	// A session folder is named after a project, but pi does not promise that, so what a
	// folder holds decides: it moves only when every session in it belongs to a dead
	// project, and a mixed folder stays where it is.
	const directories = new Map<string, Set<string>>();
	for (const project of projects) {
		for (const session of project.sessions) {
			const directory = dirname(session.path);
			const cwds = directories.get(directory) ?? new Set<string>();
			cwds.add(project.cwd);
			directories.set(directory, cwds);
		}
	}
	// "Mixed" means both kinds in one folder; a folder with no dead project in it is simply
	// not interesting and is dropped without a word.
	const mixed: string[] = [];
	for (const [directory, cwds] of directories) {
		const hasDead = [...cwds].some((cwd) => wanted.has(cwd));
		const hasAlive = [...cwds].some((cwd) => !wanted.has(cwd));
		if (hasDead && !hasAlive) continue;
		if (hasDead && hasAlive) mixed.push(directory);
		directories.delete(directory);
	}
	if (mixed.length > 0) {
		draft.checks.push({
			id: "workspace.trash",
			level: "warn",
			title: `${mixed.length} session folder${mixed.length === 1 ? "" : "s"} left in place`,
			detail: `each also holds a project that still exists: ${mixed.join(", ")}`,
		});
	}
	if (directories.size === 0) return;

	const stateDir = dirname(config.stateFile);
	const target = join(stateDir, TRASH_DIR, stamp(deps.now()));
	if (apply) await deps.mkdir(target).catch(() => undefined);

	const moved: { cwd: string; from: string; to: string }[] = [];
	for (const [directory, cwds] of directories) {
		const to = join(target, basename(directory));
		const done = apply
			? await deps.rename(directory, to).then(
					() => true,
					() => false,
				)
			: true;
		if (done) moved.push({ cwd: [...cwds][0] ?? directory, from: directory, to });
	}
	if (moved.length === 0) {
		draft.checks.push({
			id: "workspace.trash",
			level: "warn",
			title: "could not move the session files of a deleted project",
			detail: `they are still under ${join(config.agentDir, "sessions")}`,
		});
		return;
	}

	if (apply) {
		const manifest = { movedAt: deps.now().toISOString(), moves: moved };
		await deps
			.writeFile(join(target, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`)
			.catch(() => undefined);
	}
	draft.changes.push({
		kind: "sessions_trashed",
		detail: `${apply ? "moved" : "would move"} ${moved.length} session folder${moved.length === 1 ? "" : "s"} to ${target}`,
		trashPath: target,
	});
}

/**
 * Session folders with nothing in them, left behind by a deleted session.
 *
 * Nothing that holds a session is touched: a folder is removed only after a listing comes
 * back empty, and an unreadable listing counts as "not empty". Removing an empty directory
 * deletes no transcript, so this does not use the trash the way a project prune does.
 */
export async function checkEmptySessionDirs(
	config: BridgeConfig,
	deps: PreflightDeps,
	draft: Draft,
	apply: boolean,
): Promise<void> {
	const root = join(config.agentDir, "sessions");
	const names = await deps.listDir(root).catch(() => null);
	if (names === null) return;
	let removed = 0;
	for (const name of names) {
		const path = join(root, name);
		const entries = await deps.listDir(path).catch(() => null);
		if (entries === null || entries.length > 0) continue;
		const done = apply ? await deps.removeDir(path).then(() => true, () => false) : true;
		if (done) removed += 1;
	}
	if (removed === 0) return;
	draft.changes.push({
		kind: "sessions_dir_removed",
		detail: `${apply ? "removed" : "would remove"} ${removed} empty session folder${removed === 1 ? "" : "s"}`,
	});
}
