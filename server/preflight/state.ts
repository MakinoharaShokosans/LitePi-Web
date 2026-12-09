/**
 * The console's own memory of projects: the state file under `<stateDir>` and the workspaces
 * it remembers.
 *
 * A directory that is gone is not the same as a directory that was deleted: an external drive
 * that is not mounted, a network share that is down and a container volume that is not ready
 * all look like `ENOENT`. So a missing directory is only pruned when its parent still exists,
 * and its session files are moved into `<stateDir>/trash/<timestamp>/` rather than deleted.
 * Recovery is a `mv` back.
 */

import { basename, dirname } from "node:path";
import type { BridgeConfig } from "../config.ts";
import { describeJsonError } from "../http/json-error.ts";
import type { BridgeState } from "../store.ts";
import type { PreflightDeps, Probe } from "./deps.ts";
import type { Draft } from "./draft.ts";
import { stamp } from "./stamp.ts";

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

/**
 * Reads the state file for real, so a corrupt one is reported instead of silently emptied.
 *
 * Returns the projects it proved dead. Moving their session files happens once for the
 * state file and the session tree together, because the tree may prove more of them dead
 * and a single folder move keeps the report and the trash manifest in one piece.
 */
export async function checkStateFile(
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

export async function checkProjects(config: BridgeConfig, deps: PreflightDeps, draft: Draft): Promise<void> {
	const state = await deps.readState(config.stateFile).catch(() => ({ workspaces: [] }) as BridgeState);
	draft.checks.push({
		id: "workspaces",
		level: "ok",
		title: `${state.workspaces.length} project${state.workspaces.length === 1 ? "" : "s"} remembered`,
	});
}
