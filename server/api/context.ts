import type { PreflightReport } from "../../shared/types.ts";
import type { BridgeConfig } from "../config.ts";
import type { SessionPool } from "../runtime/session-pool.ts";

export interface BridgeContext {
	config: BridgeConfig;
	pool: SessionPool;
	/** Startup check, re-run on demand; cached by the caller so a reload costs nothing. */
	preflight: (refresh: boolean) => Promise<PreflightReport>;
}

/** One browser request, already resolved to the session it acts on. */
export interface BridgeRequest {
	/** Working directory the browser is acting on; still needed to open a workspace. */
	cwd: string;
	/** Session file the browser is painting, from the `X-Pi-Session` header. */
	session?: string;
	body: Record<string, unknown>;
}
