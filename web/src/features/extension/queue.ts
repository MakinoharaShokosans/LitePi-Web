/**
 * When an extension's dialog gives up on its own.
 *
 * pi sends the request once and resolves a timed one itself when the timer runs out — it writes
 * nothing back, so a console that drew the dialog anyway would hold a modal over a turn pi has
 * already moved past. Which request is drawn is no longer a rule here: notifications live in
 * `state.notices` and dialogs in `state.extensions`, so a toast cannot stand in front of a
 * question by construction.
 */

import type { ExtensionRequest } from "../../api/types.ts";

/**
 * How long the dialog lives, or `null` when it waits forever.
 *
 * Mirrors pi: a request carrying a `timeout` is resolved with its default value when the timer
 * runs out, and the console has to drop the dialog at the same moment.
 */
export function expiryOf(request: ExtensionRequest): number | null {
	const timeout = "timeout" in request ? request.timeout : undefined;
	return timeout !== undefined && timeout > 0 ? timeout : null;
}
