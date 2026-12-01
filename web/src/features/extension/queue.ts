/**
 * Which extension request is drawn next, and when one gives up on its own.
 *
 * pi sends requests one at a time and resolves a timed one itself when the timer runs out — it
 * writes nothing back, so a console that drew the dialog anyway would hold a modal over a turn
 * pi has already moved past.
 */

import type { ExtensionRequest } from "../../api/types.ts";

/**
 * The request to draw: a dialog outranks a toast.
 *
 * A turn blocked on `confirm` looks exactly like a frozen turn, so a notification that arrived
 * first must not be the thing on screen while pi waits for an answer behind it. The toast keeps
 * its place in the queue and comes back once the dialog is answered.
 */
export function nextRequest(requests: ExtensionRequest[]): ExtensionRequest | null {
	const blocking = requests.find((request) => request.method !== "notify");
	return blocking ?? requests[0] ?? null;
}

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
