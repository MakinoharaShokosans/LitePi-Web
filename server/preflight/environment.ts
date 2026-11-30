/**
 * The machine this bridge runs on: a Node new enough to strip types, pi reachable, a readable
 * agent directory, a built web UI and room left on the disk.
 *
 * Nothing here changes the machine; the checks either report a level or, through the
 * `pi.binary` error, make the report not ok.
 */

import { dirname, join } from "node:path";
import type { BridgeConfig } from "../config.ts";
import type { PreflightDeps, Probe } from "./deps.ts";
import type { Draft } from "./draft.ts";
import { checkPiBinary } from "./pi-binary.ts";
import { checkPiConfigFiles } from "./pi-config.ts";

/** Node floor the bridge is written against; below it the type stripping is not there. */
const MIN_NODE = "22.18.0";
/** A session file is a few kilobytes; this is the point where a full disk becomes likely. */
const FREE_SPACE_WARN_BYTES = 200 * 1024 * 1024;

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

export async function checkEnvironment(config: BridgeConfig, deps: PreflightDeps, draft: Draft): Promise<void> {
	if (!atLeast(deps.nodeVersion, MIN_NODE)) {
		draft.checks.push({
			id: "node",
			level: "warn",
			title: `Node ${deps.nodeVersion} is older than ${MIN_NODE}`,
			detail: "the bridge strips TypeScript types at run time, which needs a newer Node",
		});
	}

	await checkPiBinary(config, deps, draft);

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

	await checkPiConfigFiles(config, deps, draft);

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
