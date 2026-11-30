/**
 * Report assembly: runs the state, session tree, environment and secret checks into one draft,
 * applies the safe part of it, and turns the result into the `PreflightReport` the console
 * shows.
 *
 * The checks fill a shared `Draft` because the later steps depend on the earlier ones: a
 * project is moved to the trash once for the state file and the session tree together, and the
 * config notes are appended last so a typo in `litepi.config.json` shows up next to the checks.
 */

import type { PreflightReport } from "../../shared/types.ts";
import type { BridgeConfig } from "../config.ts";
import type { PreflightDeps } from "./deps.ts";
import { REAL_DEPS } from "./deps.ts";
import type { Draft } from "./draft.ts";
import { checkEnvironment } from "./environment.ts";
import { checkSecret } from "./secret.ts";
import { checkEmptySessionDirs, checkSessionTree, trashProjects } from "./sessions.ts";
import { checkProjects, checkStateFile } from "./state.ts";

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
