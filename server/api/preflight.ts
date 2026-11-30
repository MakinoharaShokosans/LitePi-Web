import type { PreflightReport } from "../../shared/types.ts";
import type { BridgeContext, BridgeRequest } from "./context.ts";

/**
 * The startup check: what is wrong with this machine, and what the bridge changed on disk.
 *
 * `?refresh=1` runs it again — a mounted drive, a fixed `settings.json` or a deleted
 * project should not need a bridge restart to show up.
 */
export async function preflight(context: BridgeContext, request: BridgeRequest): Promise<PreflightReport> {
	const flag = request.body.refresh;
	return context.preflight(flag === "1" || flag === "true");
}
