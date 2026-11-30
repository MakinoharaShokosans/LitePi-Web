/**
 * The bridge's startup check: is this machine able to run the console, and which projects
 * the console remembers are not on disk any more.
 *
 * The check itself is split by concern under `server/preflight/` — the pi binary, pi's config
 * files, the remembered workspaces, the session tree, the machine around them, the cookie
 * secret and the report that ties them together. This file is the one specifier every importer
 * uses; it names every exported name explicitly, so a name that is only exported from its own
 * module is not part of the module's surface yet.
 */

export { atLeast } from "./preflight/environment.ts";
export { inspectState, type StateInspection } from "./preflight/state.ts";
export { runPreflight, type PreflightOptions } from "./preflight/report.ts";
export type { PreflightDeps } from "./preflight/deps.ts";
