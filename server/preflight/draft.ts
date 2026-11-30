/**
 * The report under construction.
 *
 * Each check adds to one draft instead of returning its own findings, because the steps
 * depend on each other: the session tree may prove a project dead that the state file still
 * lists, and the trash pass runs once for both. `runPreflight` turns the finished draft into
 * the report the console shows.
 */

import type { PreflightChange, PreflightCheck } from "../../shared/types.ts";

export interface Draft {
	checks: PreflightCheck[];
	changes: PreflightChange[];
	unmounted: string[];
}
