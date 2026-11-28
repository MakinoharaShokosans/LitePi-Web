/**
 * The `X-Pi-Session` request header.
 *
 * Header values are ISO-8859-1, and a session path may hold any Unicode the file
 * system allows, so the path travels percent-encoded. Decoding happens here, once,
 * for every route.
 */

import type { IncomingMessage } from "node:http";
import { HttpError } from "./http-error.ts";

export const SESSION_HEADER = "x-pi-session";

/** The session a request acts on, or undefined when the browser named none. */
export function sessionFromHeaders(headers: IncomingMessage["headers"]): string | undefined {
	const raw = headers[SESSION_HEADER];
	if (typeof raw !== "string" || raw.trim().length === 0) return undefined;
	try {
		return decodeURIComponent(raw);
	} catch {
		throw HttpError.badRequest("the session header is not a valid path");
	}
}
