/**
 * The bridge's startup check: is this machine able to run the console, and which projects
 * the console remembers are not on disk any more.
 *
 * Two rules shape everything here. Nothing that works today may stop working because a
 * check is unsure, and a directory that is gone is not the same as a directory that was
 * deleted: an external drive that is not mounted, a network share that is down and a
 * container volume that is not ready all look like `ENOENT`. So a missing directory is
 * only pruned when its parent still exists, and its session files are moved into
 * `<stateDir>/trash/<timestamp>/` rather than deleted. Recovery is a `mv` back.
 */

import { execFile } from "node:child_process";
import { constants, type Stats } from "node:fs";
import { access, chmod, mkdir, readdir, readFile, rename, rmdir, stat, statfs, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { promisify } from "node:util";
import type { PreflightChange, PreflightCheck, PreflightReport } from "../shared/types.ts";
import type { BridgeConfig } from "./config.ts";
import { describeJsonError } from "./json-error.ts";
import { listProjects } from "./sessions.ts";
import { readState, writeState, type BridgeState } from "./store.ts";

/** Node floor the bridge is written against; below it the type stripping is not there. */
const MIN_NODE = "22.18.0";
/** A session file is a few kilobytes; this is the point where a full disk becomes likely. */
const FREE_SPACE_WARN_BYTES = 200 * 1024 * 1024;
/** Files pi reads at startup. They are checked for syntax only: pi owns their meaning. */
const PI_CONFIG_FILES = ["settings.json", "models.json", "models-store.json", "auth.json", "trust.json"];
const SECRET_NAME = "auth-secret";
const SECRET_MIN_CHARS = 32;
const TRASH_DIR = "trash";

/** What a path looks like from here. `denied` means "do not touch it": a permission error proves nothing. */
type Probe = "ok" | "missing" | "denied";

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

const REAL_DEPS: PreflightDeps = {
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

/** `a.b.c` compared as numbers, so `9.9.9` does not sort above `10.0.0`. */
export function atLeast(version: string, floor: string): boolean {
	const left = version.split(".").map((part) => Number.parseInt(part, 10));
	const right = floor.split(".").map((part) => Number.parseInt(part, 10));
	for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
		const a = left[index] ?? 0;
		const b = right[index] ?? 0;
		if (Number.isNaN(a)) return false;
		if (a !== b) return a > b;
	}
	return true;
}

export interface StateInspection {
	/** The state with every dead project removed, for writing back. */
	keep: BridgeState;
	/** Projects whose directory is gone and whose parent is still there: safe to prune. */
	pruned: string[];
	/** Projects that are unreachable but unproven: an unmounted drive looks like this. */
	unmounted: string[];
}

/**
 * Sorts remembered workspaces into "still there", "deleted" and "cannot tell". The
 * distinction between the last two is the parent directory: a deleted project leaves its
 * parent behind, an unmounted volume does not.
 */
export async function inspectState(
	state: BridgeState,
	check: (path: string) => Promise<Probe>,
): Promise<StateInspection> {
	const alive: string[] = [];
	const pruned: string[] = [];
	const unmounted: string[] = [];
	for (const cwd of state.workspaces) {
		const here = await check(cwd);
		if (here === "ok") {
			alive.push(cwd);
			continue;
		}
		if (here === "denied") {
			unmounted.push(cwd);
			continue;
		}
		const parent = await check(dirname(cwd));
		if (parent === "ok") pruned.push(cwd);
		else unmounted.push(cwd);
	}

	const lastSession = state.lastSession === undefined
		? undefined
		: Object.fromEntries(Object.entries(state.lastSession).filter(([cwd]) => !pruned.includes(cwd)));
	// Unreachable-but-unproven projects stay in the state file: an external drive that is
	// not mounted yet must come back with its entry intact the moment it is.
	const keepAlive = state.workspaces.filter((cwd) => !pruned.includes(cwd));
	const active = state.active !== undefined && pruned.includes(state.active) ? alive.at(-1) : state.active;
	return {
		keep: {
			workspaces: keepAlive,
			...(active !== undefined ? { active } : {}),
			...(lastSession !== undefined && Object.keys(lastSession).length > 0 ? { lastSession } : {}),
		},
		pruned,
		unmounted,
	};
}

/** A stamp that sorts lexicographically and is safe as a directory name. */
function stamp(now: Date): string {
	return now.toISOString().replace(/[:.]/g, "-").replace("Z", "");
}

export interface PreflightOptions {
	deps?: Partial<PreflightDeps>;
	/**
	 * Report only: nothing is renamed, written or chmodded. `litepi-web doctor` uses this so
	 * asking "is this machine healthy" cannot itself change the machine.
	 */
	dryRun?: boolean;
	/**
	 * What `readBridgeFile` had to ignore or did not recognise, so a typo in
	 * `litepi.config.json` shows up instead of silently using the default.
	 */
	configNotes?: string[];
}

interface Draft {
	checks: PreflightCheck[];
	changes: PreflightChange[];
	unmounted: string[];
}

/**
 * Runs the whole check and applies the safe part of it: memory of dead projects is
 * dropped, their session files are moved to the trash, a corrupt state file is set
 * aside, a loosely permissioned cookie secret is tightened. Everything else is reported.
 */
export async function runPreflight(
	config: BridgeConfig,
	options: PreflightOptions = {},
): Promise<PreflightReport> {
	const deps: PreflightDeps = { ...REAL_DEPS, ...options.deps };
	const apply = options.dryRun !== true;
	const startedAt = Date.now();
	const draft: Draft = { checks: [], changes: [], unmounted: [] };

	const fromState = await checkStateFile(config, deps, draft, apply);
	const fromSessions = await checkSessionTree(config, deps, draft);
	await checkProjects(config, deps, draft);
	await checkEnvironment(config, deps, draft);
	await checkSecret(config, deps, draft, apply);
	for (const note of options.configNotes ?? []) {
		draft.checks.push({ id: "config.values", level: "warn", title: note });
	}

	// One pass over the union, so a project both sources know about is moved once and the
	// report says "moved 3 folders" rather than the same folder twice.
	const pruned = [...new Set([...fromState, ...fromSessions])];
	if (pruned.length > 0) await trashProjects(config, deps, pruned, draft, apply);
	await checkEmptySessionDirs(config, deps, draft, apply);
	for (const cwd of fromSessions) {
		if (fromState.includes(cwd)) continue;
		draft.changes.push({
			kind: "workspace_pruned",
			detail: `${cwd} is gone; its sessions ${apply ? "were removed" : "would be removed"} from the list`,
			cwd,
		});
	}

	return {
		ok: !draft.checks.some((check) => check.level === "error"),
		ranAt: new Date(startedAt).toISOString(),
		durationMs: Date.now() - startedAt,
		checks: draft.checks,
		changes: draft.changes,
		unmounted: draft.unmounted,
	};
}

/**
 * Reads the state file for real, so a corrupt one is reported instead of silently emptied.
 *
 * Returns the projects it proved dead. Moving their session files happens once for the
 * state file and the session tree together, because the tree may prove more of them dead
 * and a single folder move keeps the report and the trash manifest in one piece.
 */
async function checkStateFile(
	config: BridgeConfig,
	deps: PreflightDeps,
	draft: Draft,
	apply: boolean,
): Promise<string[]> {
	const text = await deps.readFile(config.stateFile).catch(() => null);
	if (text !== null && text.trim().length > 0) {
		try {
			JSON.parse(text);
		} catch (error) {
			const aside = `${config.stateFile}.corrupt-${stamp(deps.now())}`;
			if (apply) await deps.rename(config.stateFile, aside).catch(() => undefined);
			draft.checks.push({
				id: "state.file",
				level: "warn",
				title: "the workspace state file was not valid JSON",
				detail: `${describeJsonError(text, error)}; it was set aside as ${basename(aside)} and the console starts with no projects`,
			});
			draft.changes.push({
				kind: "state_quarantined",
				detail: `${apply ? "moved" : "would move"} the corrupt state file to ${aside}`,
			});
		}
	}

	const state = await deps.readState(config.stateFile).catch(() => ({ workspaces: [] }) as BridgeState);
	const inspection = await inspectState(state, deps.probe);
	draft.unmounted.push(...inspection.unmounted);
	for (const cwd of inspection.unmounted) {
		draft.checks.push({
			id: "workspace.unmounted",
			level: "warn",
			title: `cannot reach ${cwd}`,
			detail: "its parent directory is gone too, so it looks unmounted rather than deleted; nothing was changed",
		});
	}

	const stateChanged =
		inspection.keep.workspaces.length !== state.workspaces.length ||
		inspection.keep.active !== state.active ||
		Object.keys(inspection.keep.lastSession ?? {}).length !== Object.keys(state.lastSession ?? {}).length;
	if (!stateChanged) return inspection.pruned;

	if (apply) await deps.writeState(config.stateFile, inspection.keep).catch(() => undefined);
	for (const cwd of inspection.pruned) {
		draft.changes.push({
			kind: "workspace_pruned",
			detail: `${cwd} is gone; ${apply ? "removed it from the project list" : "it would be removed from the project list"}`,
			cwd,
		});
	}
	return inspection.pruned;
}

/**
 * Projects the session tree still lists whose directory is gone.
 *
 * The tree is where the sidebar comes from, so a project the state file never remembered
 * (one pi created from a terminal, say) can still be a dead row. `listProjects` reports
 * `exists` from an `access` call, which answers "no" for a permission error as well, so
 * every unreachable project is probed again here: only a proven `ENOENT` whose parent still
 * exists counts as deleted, and the rest are reported the way an unmounted drive is.
 */
async function checkSessionTree(config: BridgeConfig, deps: PreflightDeps, draft: Draft): Promise<string[]> {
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
async function trashProjects(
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
async function checkEmptySessionDirs(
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

async function checkProjects(config: BridgeConfig, deps: PreflightDeps, draft: Draft): Promise<void> {
	const state = await deps.readState(config.stateFile).catch(() => ({ workspaces: [] }) as BridgeState);
	draft.checks.push({
		id: "workspaces",
		level: "ok",
		title: `${state.workspaces.length} project${state.workspaces.length === 1 ? "" : "s"} remembered`,
	});
}

async function checkEnvironment(config: BridgeConfig, deps: PreflightDeps, draft: Draft): Promise<void> {
	if (!atLeast(deps.nodeVersion, MIN_NODE)) {
		draft.checks.push({
			id: "node",
			level: "warn",
			title: `Node ${deps.nodeVersion} is older than ${MIN_NODE}`,
			detail: "the bridge strips TypeScript types at run time, which needs a newer Node",
		});
	}

	// The binary is a file, not a directory, so `probe` alone cannot answer this.
	const runnable = await deps.executable(config.piBin).catch(() => false);
	if (runnable) {
		const version = await deps.piVersion(config.piBin).catch(() => null);
		draft.checks.push({
			id: "pi.binary",
			level: version === null ? "warn" : "ok",
			title: version === null ? `${config.piBin} did not answer --version` : `pi ${version}`,
			detail: version === null ? "the binary exists; starting a session may still work" : config.piBin,
		});
	} else {
		draft.checks.push({
			id: "pi.binary",
			level: "error",
			title: `no runnable pi at ${config.piBin}`,
			detail: "install pi, or point LITEPI_PI_BIN at the binary; the console can read sessions but cannot run one",
		});
	}

	const agentDir = await deps.probe(config.agentDir).catch(() => "denied" as Probe);
	if (agentDir !== "ok") {
		draft.checks.push({
			id: "agent.dir",
			level: "error",
			title: `agent directory ${agentDir === "missing" ? "does not exist" : "cannot be read"}: ${config.agentDir}`,
			detail: "set PI_CODING_AGENT_DIR, or start pi once so it creates its directory",
		});
	}
	const sessionsHere = await deps.probe(join(config.agentDir, "sessions")).catch(() => "denied" as Probe);
	if (agentDir === "ok" && sessionsHere === "missing") {
		draft.checks.push({
			id: "agent.sessions",
			level: "info",
			title: "no sessions yet",
			detail: `pi will create ${join(config.agentDir, "sessions")} on its first run`,
		});
	}

	for (const name of PI_CONFIG_FILES) {
		const path = join(config.agentDir, name);
		const text = await deps.readFile(path).catch(() => null);
		if (text === null || text.trim().length === 0) continue;
		try {
			JSON.parse(text);
		} catch (error) {
			draft.checks.push({
				id: `pi.config.${name}`,
				level: "error",
				title: `${name} is not valid JSON`,
				detail: `${describeJsonError(text, error)}; pi falls back to defaults while this is broken`,
			});
		}
	}

	const index = join(config.webRoot, "index.html");
	if ((await deps.probe(dirname(index)).catch(() => "denied" as Probe)) !== "ok") {
		draft.checks.push({
			id: "web.root",
			level: "warn",
			title: "the built web UI is missing",
			detail: "run `npm run build`; the API works without it, but the browser gets a 404",
		});
	}

	const free = await deps.freeBytes(config.agentDir).catch(() => null);
	if (free !== null && free < FREE_SPACE_WARN_BYTES) {
		draft.checks.push({
			id: "disk",
			level: "warn",
			title: `only ${Math.round(free / 1024 / 1024)} MB free`,
			detail: "a full disk fails a turn in the middle of writing its session file",
		});
	}
}

/** Tightens the cookie secret: a readable one is a session-stealing bug, a short one is guessable. */
async function checkSecret(
	config: BridgeConfig,
	deps: PreflightDeps,
	draft: Draft,
	apply: boolean,
): Promise<void> {
	const path = join(dirname(config.stateFile), SECRET_NAME);
	const text = await deps.readFile(path).catch(() => null);
	if (text !== null && text.trim().length >= SECRET_MIN_CHARS) {
		const info = await stat(path).then(
			(entry) => entry,
			() => null,
		);
		if (info !== null && (info.mode & 0o077) !== 0) {
			if (apply) await deps.chmod(path, 0o600).catch(() => undefined);
			draft.changes.push({
				kind: "secret_repaired",
				detail: `${apply ? "tightened" : "would tighten"} ${basename(path)} to 0600: it is readable by other users`,
			});
		}
		return;
	}
	if (text === null) return;
	draft.checks.push({
		id: "secret.length",
		level: "warn",
		title: `the cookie secret in ${basename(path)} is too short`,
		detail: "the bridge replaces it at startup, so every browser has to log in again",
	});
	draft.changes.push({ kind: "secret_rotated", detail: "replaced a weak cookie secret; all devices must log in" });
}
