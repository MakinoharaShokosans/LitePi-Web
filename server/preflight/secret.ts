/**
 * The cookie-signing secret next to the state file: a readable one is a session-stealing bug,
 * a short one is guessable. The bridge replaces a short secret at startup, which is why it is
 * reported as a change rather than a warning only.
 */

import { stat } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import type { BridgeConfig } from "../config.ts";
import type { PreflightDeps } from "./deps.ts";
import type { Draft } from "./draft.ts";

const SECRET_NAME = "auth-secret";
const SECRET_MIN_CHARS = 32;

/** Tightens the cookie secret: a readable one is a session-stealing bug, a short one is guessable. */
export async function checkSecret(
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
