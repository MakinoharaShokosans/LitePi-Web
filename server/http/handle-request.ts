/**
 * One browser request, from the origin check to the last byte.
 *
 * The chain is short but ordered, and the order is the point: a wrong origin is refused before
 * any password is compared, the login endpoints answer before the gate that would 401 them, and
 * a route's own error is the only thing that ever becomes a 500 — everything else has an answer.
 *
 * This lived in `main.ts` as one 100-line callback. Keeping it here means the file that starts
 * the process no longer contains the HTTP contract, and the chain can be read top to bottom.
 */

import type { IncomingMessage, ServerResponse } from "node:http";
import type { BridgeContext } from "../api/context.ts";
import type { BridgeConfig } from "../config.ts";
import { createAuthEndpoints } from "./auth-endpoints.ts";
import { isAuthenticated, type Auth } from "./auth.ts";
import type { Frames } from "./frames.ts";
import { statusOf } from "./http-error.ts";
import { requestRefusal } from "./request-guard.ts";
import { createRouteTable, resolveCwd } from "./router.ts";
import { serveStatic } from "./serve-static.ts";
import { sessionFromHeaders } from "./session-header.ts";
import type { Diagnostic } from "../run-log.ts";

export interface HandlerOptions {
	context: BridgeContext;
	config: BridgeConfig;
	auth: Auth;
	/** Where the session secret lives, for `logout-all`. */
	stateDir: string;
	frames: Frames;
	record?: Diagnostic;
}

export function createRequestHandler({ context, config, auth, stateDir, frames, record }: HandlerOptions) {
	const routes = createRouteTable(context);
	const authEndpoints = createAuthEndpoints({ auth, stateDir, frames });
	/** Where the bridge listens; every API request has to be addressed to it. */
	const binding = { host: config.host, port: config.port };

	async function handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
		const url = new URL(request.url ?? "/", `http://${request.headers.host ?? "localhost"}`);
		const method = request.method ?? "GET";

		// Every API call, not just the writes: a GET with side effects (bootstrap starts a
		// pi process, so it can, and writes the state file) is worth as much as a POST.
		if (url.pathname.startsWith("/api/")) {
			const refusal = requestRefusal(request.headers, binding, config.allowOrigins);
			if (refusal !== null) {
				frames.sendJson(response, 403, { error: refusal });
				return;
			}
		}

		// The login itself, and the health probe `bin/litepi-web` uses, are the only endpoints
		// a stranger may reach. Everything else needs the cookie.
		if (await authEndpoints.handle(request, response, url, method)) return;

		if (url.pathname.startsWith("/api/") && url.pathname !== "/api/health" && !isAuthenticated(auth, request.headers)) {
			frames.sendJson(response, 401, { error: "unauthorized: open the console and sign in" });
			return;
		}

		if (method === "GET" && url.pathname === "/api/events") {
			frames.streamEvents(request, response);
			return;
		}

		const route = routes.find((candidate) => candidate.method === method && candidate.path === url.pathname);
		if (route !== undefined) {
			const startedAt = performance.now();
			try {
				const body = method === "POST" ? await frames.readBody(request) : {};
				const session = sessionFromHeaders(request.headers);
				// A GET's parameters (`?before=30&limit=20`) reach the handler the same way a
				// POST's body does, so paging needs no second channel.
				const payload = method === "GET" ? Object.fromEntries(url.searchParams) : body;
				const resolved = {
					cwd: resolveCwd(config, method, url, payload),
					body: payload,
					...(session !== undefined ? { session } : {}),
				};
				const result = await route.handle(resolved);
				frames.sendJson(response, 200, result);
				if (route.path !== "/api/health") {
					record?.("http.request.done", { method: route.method, route: route.path, status: 200, ms: Math.round(performance.now() - startedAt) });
				}
			} catch (error) {
				const message = error instanceof Error ? error.message : String(error);
				const status = statusOf(error);
				record?.("http.request.failed", { method: route.method, route: route.path, status, ms: Math.round(performance.now() - startedAt) });
				process.stderr.write(`[bridge] ${method} ${url.pathname} failed (${status}): ${message}\n`);
				frames.sendJson(response, status, { error: message });
			}
			return;
		}

		if (url.pathname.startsWith("/api/")) {
			frames.sendJson(response, 404, { error: `unknown endpoint ${method} ${url.pathname}` });
			return;
		}

		if (method !== "GET" && method !== "HEAD") {
			frames.sendJson(response, 405, { error: "method not allowed" });
			return;
		}

		if (!(await serveStatic(config.webRoot, url.pathname, response))) {
			response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
			response.end("litepi: no built UI found. Run `npm run build` or use the Vite dev server.\n");
		}
	}

	return (request: IncomingMessage, response: ServerResponse): void => {
		void handle(request, response).catch((error: unknown) => {
			const message = error instanceof Error ? error.message : String(error);
			record?.("http.request.unhandled", { status: 500 });
			process.stderr.write(`[bridge] unhandled: ${message}\n`);
			if (!response.headersSent) frames.sendJson(response, 500, { error: message });
			else response.end();
		});
	};
}
