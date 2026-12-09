/**
 * The console bridge: serves the built web UI and exposes pi's RPC sessions over
 * `/api/*`, streaming every workspace's session events to browsers over SSE.
 *
 * Every route takes the workspace it acts on: `?cwd=` for GET, `cwd` in the JSON
 * body for POST. A missing cwd means the workspace the console is looking at.
 */

import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { dirname, extname } from "node:path";
import type { AuthState, BridgeEvent, PreflightReport } from "../shared/types.ts";
import {
	checkPassword,
	clearCookie,
	clearFailures,
	isAuthenticated,
	loadAuth,
	loginBlocked,
	noteFailure,
	rotateSecret,
	sessionCookie,
	startupProblem,
} from "./http/auth.ts";
import { loadConfig, readBridgeFileDetailed } from "./config.ts";
import { HttpError, statusOf } from "./http/http-error.ts";
import { runPreflight } from "./preflight/index.ts";
import { requestRefusal } from "./http/request-guard.ts";
import * as api from "./http/routes.ts";
import { sessionFromHeaders } from "./http/session-header.ts";
import { SessionPool } from "./runtime/session-pool.ts";
import { cacheControl, staticPaths } from "./http/static.ts";

const configFile = readBridgeFileDetailed();
if (configFile.syntaxError !== undefined) {
	// Silence would be the dangerous part: every setting in that file is unused, so a
	// bridge that looks password-protected may be listening on a wildcard with none.
	process.stderr.write(
		[
			`[bridge] litepi.config.json is not valid JSON: ${configFile.syntaxError}`,
			"[bridge] refusing to start: no setting in that file was read, so host, port and password",
			"         would all fall back to their defaults.",
			"[bridge] fix the file, or delete it to start with the defaults.",
			"",
		].join("\n"),
	);
	process.exit(1);
}
const config = loadConfig(process.env, configFile.file);

// A bridge bound to a wildcard address would hand the operator's shell to the network.
const broken = startupProblem(config.host, config.password);
if (broken !== null) {
	process.stderr.write(`[bridge] ${broken}\n`);
	process.exit(1);
}

const stateDir = dirname(config.stateFile);
/** The last preflight run: startup does it once, `GET /api/preflight?refresh=1` again. */
let preflight = await runPreflight(config, { configNotes: configFile.notes });
reportPreflight(preflight);

const auth = await loadAuth(config.password, stateDir);

const pool = new SessionPool({
	piBin: config.piBin,
	piArgs: config.piArgs,
	stateFile: config.stateFile,
	agentDir: config.agentDir,
	idleTimeoutMs: config.idleTimeoutMs,
});

// Resume the workspace the console last used, unless one was passed explicitly.
config.cwd = await pool.init(config.cwd, config.cwdFromEnv ? "cwd" : "stored");
const context: api.BridgeContext = {
	config,
	pool,
	preflight: async (refresh) => {
		if (refresh) {
			preflight = await runPreflight(config, { configNotes: configFile.notes });
			reportPreflight(preflight);
			// A refresh may have pruned a project, and the pool writes its own copy of the
			// project list on the next change: reload it, or the next save resurrects the entry.
			if (preflight.changes.some((change) => change.kind === "workspace_pruned")) {
				await pool.init(config.cwd, "cwd");
			}
		}
		return preflight;
	},
};
/** Where the bridge listens; every API request has to be addressed to it. */
const binding = { host: config.host, port: config.port };

interface Route {
	method: "GET" | "POST";
	path: string;
	handle: (request: api.BridgeRequest) => Promise<unknown>;
}

const routes: Route[] = [
	{ method: "GET", path: "/api/bootstrap", handle: (request) => api.bootstrap(context, request.cwd, request.session) },
	{ method: "GET", path: "/api/sessions", handle: () => api.sessions(context) },
	{ method: "GET", path: "/api/workspaces", handle: () => api.workspaces(context) },
	{ method: "GET", path: "/api/files", handle: (request) => api.files(request) },
	{ method: "GET", path: "/api/state", handle: (request) => api.sessionState(context, request) },
	// A stranger may reach this one; it must not describe the machine behind it.
	{ method: "GET", path: "/api/health", handle: async () => ({ ok: true }) },
	{ method: "GET", path: "/api/messages", handle: (request) => api.messagePage(context, request) },
	{ method: "GET", path: "/api/preflight", handle: (request) => api.preflight(context, request) },
	{ method: "POST", path: "/api/workspace", handle: (request) => api.openWorkspace(context, request) },
	{
		method: "POST",
		path: "/api/workspace/register",
		handle: (request) => api.registerWorkspace(context, request),
	},
	{
		method: "POST",
		path: "/api/workspace/delete",
		handle: (request) => api.deleteWorkspace(context, request),
	},
	{
		method: "POST",
		path: "/api/workspaces/stop-all",
		handle: (request) => api.stopAll(context, request),
	},
	{ method: "POST", path: "/api/session/open", handle: (request) => api.openSession(context, request) },
	{
		method: "POST",
		path: "/api/workspace/close",
		handle: (request) => api.closeWorkspace(context, request),
	},
	{
		method: "POST",
		path: "/api/workspace/forget",
		handle: (request) => api.forgetWorkspace(context, request),
	},
	{ method: "GET", path: "/api/settings", handle: (request) => api.settings(context, request) },
	{ method: "POST", path: "/api/settings", handle: (request) => api.saveSettings(context, request) },
	{ method: "GET", path: "/api/project-config", handle: (request) => api.projectConfig(context, request) },
	{ method: "GET", path: "/api/project-file", handle: (request) => api.projectFile(context, request) },
	{ method: "GET", path: "/api/fs", handle: (request) => api.browse(context, request) },
	{ method: "GET", path: "/api/skills", handle: (request) => api.skills(context, request) },
	{ method: "GET", path: "/api/skill", handle: (request) => api.skill(context, request) },
	{ method: "GET", path: "/api/providers", handle: (request) => api.providers(context, request) },
	{
		method: "POST",
		path: "/api/providers",
		handle: (request) => api.saveProviderConfig(context, request),
	},
	{
		method: "POST",
		path: "/api/providers/remove",
		handle: (request) => api.removeProviderConfig(context, request),
	},
	{
		method: "POST",
		path: "/api/providers/key",
		handle: (request) => api.saveProviderKeyConfig(context, request),
	},
	{
		method: "POST",
		path: "/api/providers/signout",
		handle: (request) => api.signOutProviderConfig(context, request),
	},
	{
		method: "POST",
		path: "/api/providers/probe",
		handle: (request) => api.probeProviderConfig(context, request),
	},
	{
		method: "POST",
		path: "/api/models/reload",
		handle: (request) => api.reloadModels(context, request),
	},
	{ method: "POST", path: "/api/prompt", handle: (request) => api.prompt(context, request) },
	{ method: "POST", path: "/api/abort", handle: (request) => api.abort(context, request) },
	{ method: "POST", path: "/api/queue/clear", handle: (request) => api.clearQueue(context, request) },
	{ method: "POST", path: "/api/model", handle: (request) => api.setModel(context, request) },
	{ method: "POST", path: "/api/thinking", handle: (request) => api.setThinking(context, request) },
	{ method: "POST", path: "/api/compact", handle: (request) => api.compact(context, request) },
	{ method: "POST", path: "/api/auto-compaction", handle: (request) => api.setAutoCompaction(context, request) },
	{ method: "POST", path: "/api/auto-retry", handle: (request) => api.setAutoRetry(context, request) },
	{ method: "POST", path: "/api/retry/abort", handle: (request) => api.abortRetry(context, request) },
	{ method: "POST", path: "/api/steering-mode", handle: (request) => api.setSteeringMode(context, request) },
	{ method: "POST", path: "/api/follow-up-mode", handle: (request) => api.setFollowUpMode(context, request) },
	{ method: "POST", path: "/api/session/new", handle: (request) => api.newSession(context, request) },
	{ method: "POST", path: "/api/session/fork", handle: (request) => api.forkSession(context, request) },
	{ method: "POST", path: "/api/session/stop", handle: (request) => api.stopSession(context, request) },
	{ method: "POST", path: "/api/session/rename", handle: (request) => api.renameSession(context, request) },
	{ method: "POST", path: "/api/session/delete", handle: (request) => api.deleteSession(context, request) },
	{ method: "POST", path: "/api/extension-ui", handle: (request) => api.extensionUi(context, request) },
	{ method: "POST", path: "/api/diff", handle: (request) => api.turnDiff(context, request) },
	{ method: "POST", path: "/api/revert", handle: (request) => api.revertFiles(context, request) },
];

const MIME_TYPES: Record<string, string> = {
	".html": "text/html; charset=utf-8",
	".js": "text/javascript; charset=utf-8",
	".css": "text/css; charset=utf-8",
	".json": "application/json; charset=utf-8",
	".svg": "image/svg+xml",
	".png": "image/png",
	".woff2": "font/woff2",
	".map": "application/json; charset=utf-8",
};

/** Prompts may carry images, so the cap is well above a text-only request. */
const MAX_BODY_BYTES = 16 * 1024 * 1024;

/** Open SSE responses; every frame goes to all of them so tabs stay in step. */
const streams = new Set<ServerResponse>();

/**
 * How much unread data one tab may hold before it is skipped.
 *
 * A backgrounded tab, a sleeping laptop or a stalled proxy stops reading but keeps the socket
 * open, and every write goes into the bridge's heap: a long turn of token deltas is megabytes.
 * A tab this far behind has already missed the point of the stream — the next frame it can read
 * carries the state, and frames are idempotent updates, not a log it must have in full.
 */
const MAX_STREAM_BACKLOG_BYTES = 4 * 1024 * 1024;

function broadcast(frame: BridgeEvent | Record<string, unknown>): void {
	const data = `data: ${JSON.stringify(frame)}\n\n`;
	for (const stream of streams) {
		if (stream.writableLength > MAX_STREAM_BACKLOG_BYTES) continue;
		stream.write(data);
	}
}

/** pi events go out tagged with both, so a tab only folds its own session's frames. */
pool.onEvent((session, event) => broadcast({ ...event, workspace: session.cwd, session: session.sessionFile }));
pool.onBridgeEvent((event) => broadcast(event));

function sendJson(response: ServerResponse, status: number, payload: unknown, headers: Record<string, string> = {}): void {
	const body = JSON.stringify(payload);
	response.writeHead(status, {
		"Content-Type": "application/json; charset=utf-8",
		"Cache-Control": "no-store",
		...headers,
	});
	response.end(body);
}

async function readBody(request: IncomingMessage): Promise<Record<string, unknown>> {
	const chunks: Buffer[] = [];
	let size = 0;
	for await (const chunk of request) {
		const buffer = chunk as Buffer;
		size += buffer.length;
		if (size > MAX_BODY_BYTES) throw HttpError.tooLarge("request body too large");
		chunks.push(buffer);
	}
	if (chunks.length === 0) return {};
	const text = Buffer.concat(chunks).toString("utf8").trim();
	if (text.length === 0) return {};
	let parsed: unknown;
	try {
		parsed = JSON.parse(text);
	} catch {
		throw HttpError.badRequest("request body is not valid JSON");
	}
	if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
		throw HttpError.badRequest("request body must be a JSON object");
	}
	return parsed as Record<string, unknown>;
}

/** SSE feed of every workspace's session events, each tagged with its cwd. */
function streamEvents(request: IncomingMessage, response: ServerResponse): void {
	response.writeHead(200, {
		"Content-Type": "text/event-stream; charset=utf-8",
		"Cache-Control": "no-cache, no-transform",
		Connection: "keep-alive",
		"X-Accel-Buffering": "no",
	});
	// push the status line now: an idle stream writes nothing until the first heartbeat, and
	// a browser only fires `open` once it has the headers, which it would otherwise miss for 15s.
	response.flushHeaders();

	streams.add(response);
	const heartbeat = setInterval(() => response.write(": ping\n\n"), 15_000);
	const cleanup = () => {
		clearInterval(heartbeat);
		streams.delete(response);
	};
	request.on("close", cleanup);
	response.on("error", cleanup);
}

async function serveStatic(pathname: string, response: ServerResponse): Promise<boolean> {
	const paths = staticPaths(pathname, config.webRoot);
	if (paths === null) return false;

	const named = await stat(paths.candidate).catch(() => null);
	const file = named?.isFile() ? paths.candidate : paths.fallback;
	const info = await stat(file).catch(() => null);
	if (info === null || !info.isFile()) return false;

	response.writeHead(200, {
		"Content-Type": MIME_TYPES[extname(file)] ?? "application/octet-stream",
		"Cache-Control": cacheControl(file, paths.candidate),
	});
	// The file can go away between the `stat` above and the open (a build replaces `dist`), and
	// `pipe` does not forward the source's error: unhandled, it takes the bridge down with it.
	const stream = createReadStream(file);
	stream.on("error", () => response.destroy());
	stream.pipe(response);
	return true;
}

/** `?cwd=` wins for GET, the JSON body wins for POST, otherwise the current workspace. */
function resolveCwd(method: string, url: URL, body: Record<string, unknown>): string {
	const raw = method === "GET" ? url.searchParams.get("cwd") : body.cwd;
	return typeof raw === "string" && raw.trim().length > 0 ? raw : config.cwd;
}


const server = createServer((request, response) => {
	void (async () => {
		const url = new URL(request.url ?? "/", `http://${request.headers.host ?? "localhost"}`);
		const method = request.method ?? "GET";

		// Every API call, not just the writes: a GET with side effects (bootstrap starts a
		// pi process, so it can, and writes the state file) is worth as much as a POST.
		if (url.pathname.startsWith("/api/")) {
			const refusal = requestRefusal(request.headers, binding, config.allowOrigins);
			if (refusal !== null) {
				sendJson(response, 403, { error: refusal });
				return;
			}
		}

		// The login itself, and the health probe `bin/litepi-web` uses, are the only endpoints
		// a stranger may reach. Everything else needs the cookie.
		if (url.pathname === "/api/auth/status") {
			sendJson(response, 200, {
				required: auth.required,
				authenticated: isAuthenticated(auth, request.headers),
			} satisfies AuthState);
			return;
		}

		if (url.pathname === "/api/auth" && method === "POST") {
			const address = request.socket.remoteAddress ?? "unknown";
			const blockedFor = loginBlocked(address);
			if (blockedFor > 0) {
				sendJson(response, 429, { error: `too many attempts; wait ${Math.ceil(blockedFor / 1000)}s` });
				return;
			}
			const body = (await readBody(request).catch(() => ({}))) as Record<string, unknown>;
			const password = typeof body.password === "string" ? body.password : "";
			if (!auth.required || !checkPassword(auth, password)) {
				noteFailure(address);
				sendJson(response, 401, { error: "password incorrect" });
				return;
			}
			clearFailures(address);
			sendJson(response, 200, { ok: true }, { "Set-Cookie": sessionCookie(auth) });
			return;
		}

		if ((url.pathname === "/api/auth/logout" || url.pathname === "/api/auth/logout-all") && method === "POST") {
			if (!isAuthenticated(auth, request.headers)) {
				sendJson(response, 401, { error: "unauthorized" });
				return;
			}
			if (url.pathname === "/api/auth/logout-all") await rotateSecret(auth, stateDir);
			sendJson(response, 200, { ok: true }, { "Set-Cookie": clearCookie() });
			return;
		}

		if (url.pathname.startsWith("/api/") && url.pathname !== "/api/health" && !isAuthenticated(auth, request.headers)) {
			sendJson(response, 401, { error: "unauthorized: open the console and sign in" });
			return;
		}

		if (method === "GET" && url.pathname === "/api/events") {
			streamEvents(request, response);
			return;
		}

		const route = routes.find((candidate) => candidate.method === method && candidate.path === url.pathname);
		if (route !== undefined) {
			try {
				const body = method === "POST" ? await readBody(request) : {};
				const session = sessionFromHeaders(request.headers);
				// A GET's parameters (`?before=30&limit=20`) reach the handler the same way a
				// POST's body does, so paging needs no second channel.
				const payload = method === "GET" ? Object.fromEntries(url.searchParams) : body;
				const resolved = {
					cwd: resolveCwd(method, url, payload),
					body: payload,
					...(session !== undefined ? { session } : {}),
				};
				sendJson(response, 200, await route.handle(resolved));
			} catch (error) {
				const message = error instanceof Error ? error.message : String(error);
				const status = statusOf(error);
				process.stderr.write(`[bridge] ${method} ${url.pathname} failed (${status}): ${message}\n`);
				sendJson(response, status, { error: message });
			}
			return;
		}

		if (url.pathname.startsWith("/api/")) {
			sendJson(response, 404, { error: `unknown endpoint ${method} ${url.pathname}` });
			return;
		}

		if (method !== "GET" && method !== "HEAD") {
			sendJson(response, 405, { error: "method not allowed" });
			return;
		}

		if (!(await serveStatic(url.pathname, response))) {
			response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
			response.end("litepi: no built UI found. Run `npm run build` or use the Vite dev server.\n");
		}
	})().catch((error: unknown) => {
		const message = error instanceof Error ? error.message : String(error);
		process.stderr.write(`[bridge] unhandled: ${message}\n`);
		if (!response.headersSent) sendJson(response, 500, { error: message });
		else response.end();
	});
});

/**
 * One line saying the check ran, then one line per thing worth reading.
 *
 * `ok` and `info` checks stay out of the terminal: a working start should not print a
 * wall of green. They are still in the report, for the panel.
 */
function reportPreflight(report: PreflightReport): void {
	const warnings = report.checks.filter((check) => check.level === "warn").length;
	const errors = report.checks.filter((check) => check.level === "error").length;
	const verdict = errors > 0 ? `${errors} error${errors === 1 ? "" : "s"}` : warnings > 0 ? `${warnings} warning${warnings === 1 ? "" : "s"}` : "ok";
	process.stderr.write(`[bridge] preflight: ${verdict} (${report.checks.length} checks, ${report.durationMs} ms)\n`);
	for (const change of report.changes) process.stderr.write(`[bridge] changed: ${change.detail}\n`);
	for (const check of report.checks) {
		if (check.level !== "warn" && check.level !== "error") continue;
		const detail = check.detail === undefined ? "" : ` — ${check.detail}`;
		process.stderr.write(`[bridge] ${check.level}: ${check.title}${detail}\n`);
	}
}

async function shutdown(): Promise<void> {
	server.close();
	await pool.closeAll();
	process.exit(0);
}

process.on("SIGINT", () => void shutdown());
process.on("SIGTERM", () => void shutdown());

/**
 * A port that is taken is the most likely reason a bridge fails to start, and Node's default
 * is an unhandled `error` event: a stack trace that never says which port or what to do.
 */
server.on("error", (error: NodeJS.ErrnoException) => {
	if (error.code === "EADDRINUSE") {
		process.stderr.write(
			[
				`[bridge] cannot listen on ${config.host}:${config.port}: the port is taken.`,
				`[bridge] another bridge is probably running: open http://127.0.0.1:${config.port} instead,`,
				`         or start this one elsewhere with LITEPI_PORT=4400.`,
				"",
			].join("\n"),
		);
		process.exit(1);
	}
	if (error.code === "EACCES") {
		process.stderr.write(
			`[bridge] cannot listen on ${config.host}:${config.port}: ports below 1024 need privileges.\n`,
		);
		process.exit(1);
	}
	process.stderr.write(`[bridge] cannot listen on ${config.host}:${config.port}: ${error.message}\n`);
	process.exit(1);
});

server.listen(config.port, config.host, () => {
	process.stdout.write(
		`litepi-web bridge on http://${config.host}:${config.port} · cwd=${config.cwd} · pi=${config.piBin}\n`,
	);
});

// Start the resumed workspace's process only when the operator asked for that: opening
// a console must not spawn an agent nobody requested.
if (config.startupOpenSession) {
	void pool.open(config.cwd).catch((error: unknown) => {
		process.stderr.write(`[bridge] cannot open ${config.cwd}: ${String(error)}\n`);
	});
} else {
	process.stdout.write("[bridge] no pi process started; the console starts one on demand\n");
}
