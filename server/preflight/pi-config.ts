/**
 * pi's own config files, checked for syntax only: pi owns their meaning, and a broken one
 * makes it fall back to its defaults without saying so.
 *
 * `models.json` and `models-store.json` hold the provider catalog the settings panel edits,
 * `auth.json` the credentials for it; `settings.json` and `trust.json` are pi's other startup
 * files and are checked here because they are read at the same moment.
 */

import { join } from "node:path";
import type { BridgeConfig } from "../config.ts";
import { describeJsonError } from "../http/json-error.ts";
import type { PreflightDeps } from "./deps.ts";
import type { Draft } from "./draft.ts";

/** Files pi reads at startup. They are checked for syntax only: pi owns their meaning. */
const PI_CONFIG_FILES = ["settings.json", "models.json", "models-store.json", "auth.json", "trust.json"];

export async function checkPiConfigFiles(config: BridgeConfig, deps: PreflightDeps, draft: Draft): Promise<void> {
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
}
