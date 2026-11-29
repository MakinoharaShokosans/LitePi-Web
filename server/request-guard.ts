/**
 * Whether a request may touch the bridge.
 *
 * The bridge listens on loopback and holds no session of its own, so a request has to
 * prove two things: it comes from a page this bridge served, not another site's form
 * post, and it is addressed to a name this bridge answers to. The second half is what
 * stops DNS rebinding: a page on `evil.com` that resolves to 127.0.0.1 sends
 * `Host: evil.com`, so comparing Origin with Host alone would let it through and it
 * could repoint a provider at a server that would be handed the stored key.
 */

import type { IncomingHttpHeaders } from "node:http";

/** What the bridge is listening on, as configured at startup. */
export interface BridgeBinding {
	host: string;
	port: number;
}

/**
 * Origins allowed to talk to this bridge besides the ones that equal its own Host.
 *
 * A development proxy is the case: the page is served by Vite on :5174 and `/api` is
 * forwarded to the bridge, so every POST carries `Origin: http://127.0.0.1:5174` while
 * `Host` is the bridge's own — a mismatch the equality check would refuse, which shows up
 * as the console's first action (`POST /api/session/open`) failing with 403 while every
 * GET works. An empty list is the normal case.
 */
export type AllowedOrigins = readonly string[];

/** Bound to every interface: which addresses reach it is not knowable before a request. */
function wildcardBind(binding: BridgeBinding): boolean {
	return binding.host === "0.0.0.0" || binding.host === "::";
}

/** Every name a browser may use to reach a bridge bound to `binding.host`. */
function ownHosts(binding: BridgeBinding): Set<string> {
	return new Set([binding.host, "127.0.0.1", "localhost", "::1", "[::1]"]);
}

/**
 * Why a request is refused, or `null` when it may run.
 *
 * Requests without an Origin are allowed: curl and scripts are not subject to a
 * browser's ambient authority, so there is no other site to protect them from.
 */
export function requestRefusal(
	headers: IncomingHttpHeaders,
	binding: BridgeBinding,
	allowOrigins: AllowedOrigins = [],
): string | null {
	const origin = headers.origin;
	if (origin !== undefined) {
		let originHost: string | null;
		let normalized: string | null;
		try {
			const url = new URL(origin);
			originHost = url.host;
			normalized = url.origin;
		} catch {
			originHost = null;
			normalized = null;
		}
		// An allowlisted origin is an explicit decision by the operator; the Host check below
		// still has to pass for a loopback bind, so this cannot be an open door.
		const allowed = normalized !== null && allowOrigins.includes(normalized);
		if (!allowed && (originHost === null || originHost !== headers.host)) {
			return "cross-origin requests are refused";
		}
	}

	// A wildcard bind accepts the machine's every address, so there is no name to compare
	// against; the Origin check above is the whole guard there.
	if (wildcardBind(binding)) return null;

	const host = headers.host;
	if (host === undefined) return "refusing a request with no Host header";

	let url: URL;
	try {
		url = new URL(`http://${host}`);
	} catch {
		return `refusing a request to an unreadable Host: ${host}`;
	}
	const port = url.port === "" ? 80 : Number(url.port);
	if (port !== binding.port || !ownHosts(binding).has(url.hostname)) {
		return `refusing a request to Host ${host}: this bridge is ${binding.host}:${binding.port}`;
	}
	return null;
}
