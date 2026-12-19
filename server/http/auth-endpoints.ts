/**
 * The four ways in that do not need a session cookie, and the gate everything else passes.
 *
 * `GET /api/auth/status` and `POST /api/auth` are what the login screen talks to; the two
 * logout paths are how an operator ends a shift. They were inline in `main.ts`, in the middle
 * of the request chain, which put a password comparison and a cookie header in a file whose
 * job is to start a process.
 */

import type { IncomingMessage, ServerResponse } from "node:http";
import type { AuthState } from "../../shared/types.ts";
import {
	checkPassword,
	clearCookie,
	clearFailures,
	isAuthenticated,
	loginBlocked,
	noteFailure,
	rotateSecret,
	sessionCookie,
	type Auth,
} from "./auth.ts";
import type { Frames } from "./frames.ts";

export interface AuthEndpoints {
	/** True when this answered: the caller writes nothing more and stops. */
	handle(request: IncomingMessage, response: ServerResponse, url: URL, method: string): Promise<boolean>;
}

export interface AuthEndpointOptions {
	auth: Auth;
	/** Where the session secret lives, so `logout-all` can rotate it on disk. */
	stateDir: string;
	frames: Frames;
}

export function createAuthEndpoints({ auth, stateDir, frames }: AuthEndpointOptions): AuthEndpoints {
	const status = (request: IncomingMessage, response: ServerResponse): void => {
		frames.sendJson(response, 200, {
			required: auth.required,
			authenticated: isAuthenticated(auth, request.headers),
		} satisfies AuthState);
	};

	const login = async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
		const address = request.socket.remoteAddress ?? "unknown";
		const blockedFor = loginBlocked(address);
		if (blockedFor > 0) {
			frames.sendJson(response, 429, { error: `too many attempts; wait ${Math.ceil(blockedFor / 1000)}s` });
			return;
		}
		const body = (await frames.readBody(request).catch(() => ({}))) as Record<string, unknown>;
		const password = typeof body.password === "string" ? body.password : "";
		if (!auth.required || !checkPassword(auth, password)) {
			noteFailure(address);
			frames.sendJson(response, 401, { error: "password incorrect" });
			return;
		}
		clearFailures(address);
		frames.sendJson(response, 200, { ok: true }, { "Set-Cookie": sessionCookie(auth) });
	};

	const logout = async (
		request: IncomingMessage,
		response: ServerResponse,
		everywhere: boolean,
	): Promise<void> => {
		if (!isAuthenticated(auth, request.headers)) {
			frames.sendJson(response, 401, { error: "unauthorized" });
			return;
		}
		if (everywhere) await rotateSecret(auth, stateDir);
		frames.sendJson(response, 200, { ok: true }, { "Set-Cookie": clearCookie() });
	};

	return {
		async handle(request, response, url, method) {
			if (url.pathname === "/api/auth/status") {
				status(request, response);
				return true;
			}
			if (url.pathname === "/api/auth" && method === "POST") {
				await login(request, response);
				return true;
			}
			if (method === "POST" && url.pathname === "/api/auth/logout") {
				await logout(request, response, false);
				return true;
			}
			if (method === "POST" && url.pathname === "/api/auth/logout-all") {
				await logout(request, response, true);
				return true;
			}
			return false;
		},
	};
}
