/**
 * The pi executable check: the console can read sessions without pi, but it cannot start one,
 * so a missing or silent binary is the one error-level finding among the environment checks.
 */

import type { BridgeConfig } from "../config.ts";
import type { PreflightDeps } from "./deps.ts";
import type { Draft } from "./draft.ts";

export async function checkPiBinary(config: BridgeConfig, deps: PreflightDeps, draft: Draft): Promise<void> {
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
}
