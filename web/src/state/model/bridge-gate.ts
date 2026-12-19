/**
 * Two facts about the link that a tab decides once, not on every render.
 *
 * `mayTalkToBridge` is the gate in front of the event stream. The password question comes
 * first: a stream opened before the cookie exists answers 401, and the tab would read that as
 * a lost link. Everything else — which session is painted, which workspace, how many turns are
 * held — is a question about the transcript, so none of it belongs in this decision: a stream
 * torn down on every session switch drops the frames that arrive while the new `EventSource`
 * is connecting, and those frames are the turn that was still running.
 *
 * `connectedStatus` names the transport that is answering right now. A transport, not a state
 * field, so the reducer never has to read the module that owns the choice.
 */

import type { AuthState } from "../../api/types.ts";
import type { ConnectionStatus } from "./types.ts";

/** Whether this tab may hold the bridge's event stream at all. */
export function mayTalkToBridge(state: { authKnown: boolean; auth: AuthState }): boolean {
	if (!state.authKnown) return false;
	// A bridge that wants a password it has not been given is a bridge this tab cannot call.
	return !(state.auth.required && !state.auth.authenticated);
}

/** The status a transport that is answering right now earns. */
export function connectedStatus(mode: "bridge" | "demo"): ConnectionStatus {
	return mode === "bridge" ? "bridge" : "demo";
}
