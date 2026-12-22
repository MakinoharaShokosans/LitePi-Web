/**
 * The console bridge: serves the built web UI and exposes pi's RPC sessions over
 * `/api/*`, streaming every workspace's session events to browsers over SSE.
 *
 * This file is the assembly line and nothing else. It reads `litepi.config.json`, refuses to
 * start when a setting would hand the machine to the network, runs the startup check, builds
 * the pool of pi processes and hands the HTTP surface to `server/http/`. A route table, a
 * password comparison and a request chain are all one directory down: what is left here is
 * what to start, in what order, and how to stop.
 *
 * Every route takes the workspace it acts on: `?cwd=` for GET, `cwd` in the JSON body for POST.
 * A missing cwd means the workspace the console is looking at.
 */

import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { dirname } from "node:path";
import type { PreflightReport } from "../shared/types.ts";
import { loadConfig, readBridgeFileDetailed, startupProblem } from "./config.ts";
import { loadAuth } from "./http/auth.ts";
import { createFrames } from "./http/frames.ts";
import { createRequestHandler } from "./http/handle-request.ts";
import * as api from "./http/routes.ts";
import { runPreflight } from "./preflight/index.ts";
import { SessionPool } from "./runtime/session-pool.ts";
import { openRunLog, type Diagnostic } from "./run-log.ts";

const configFile = readBridgeFileDetailed();
const config = loadConfig(process.env, configFile.file);
const stateDir = dirname(config.stateFile);
const startedAt = performance.now();
const log = await openRunLog(stateDir);
const record: Diagnostic = log?.record ?? (() => {});
if (log) process.stderr.write(`[bridge] diagnostics: ${log.path}\n`);
record("bridge.start", { pid: process.pid, node: process.version });

const failStartup = async (stage: string, code?: string): Promise<never> => {
	record("bridge.start.failed", { stage, code: code ?? null });
	await log?.close();
	process.exit(1);
};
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
	await failStartup("config.json");
}

// A bridge bound to a wildcard address would hand the operator's shell to the network.
const broken = startupProblem(config.host, config.password);
if (broken !== null) {
	process.stderr.write(`[bridge] ${broken}\n`);
	await failStartup("config.binding");
}

record("config.loaded", { host: config.host, port: config.port, startupOpenSession: config.startupOpenSession, notes: configFile.notes.length });
/** The last preflight run: startup does it once, `GET /api/preflight?refresh=1` again. */
process.stderr.write("[bridge] checking startup requirements…\n");
record("preflight.start");
let preflight = await startupStep("preflight", runPreflight(config, { configNotes: configFile.notes }));
reportPreflight(preflight);
if (!preflight.ok) process.stderr.write("[bridge] HTTP startup will continue; some features may be unavailable. See the checks above.\n");

const auth = await startupStep("auth", loadAuth(config.password, stateDir));
record("auth.ready");

const pool = new SessionPool({
	piBin: config.piBin,
	piArgs: config.piArgs,
	stateFile: config.stateFile,
	agentDir: config.agentDir,
	idleTimeoutMs: config.idleTimeoutMs,
	record,
});

// Resume the workspace the console last used, unless one was passed explicitly.
config.cwd = await startupStep("workspace", pool.init(config.cwd, config.cwdFromEnv ? "cwd" : "stored"));
record("workspace.ready", { source: config.cwdFromEnv ? "explicit" : "stored-or-default", cwd: config.cwd });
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

/** Every frame, every reply and the open streams: the bridge's HTTP plumbing. */
const frames = createFrames();

/** pi events go out tagged with both, so a tab only folds its own session's frames. */
pool.onEvent((session, event) =>
	frames.broadcast({ ...event, workspace: session.cwd, session: session.sessionFile }),
);
pool.onBridgeEvent((event) => frames.broadcast(event));

const server = createServer(createRequestHandler({ context, config, auth, stateDir, frames, record }));

async function startupStep<T>(stage: string, work: Promise<T>): Promise<T> {
	try {
		return await work;
	} catch (error) {
		process.stderr.write(`[bridge] startup failed at ${stage}: ${String(error)}\n`);
		return failStartup(stage);
	}
}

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
	record("preflight.done", { ok: report.ok, checks: report.checks.length, warnings, errors, ms: report.durationMs });
	for (const check of report.checks) record("preflight.check", { id: check.id, level: check.level });
	for (const change of report.changes) record("preflight.change", { kind: change.kind });
	process.stderr.write(`[bridge] preflight: ${verdict} (${report.checks.length} checks, ${report.durationMs} ms)\n`);
	for (const change of report.changes) process.stderr.write(`[bridge] changed: ${change.detail}\n`);
	for (const check of report.checks) {
		if (check.level !== "warn" && check.level !== "error") continue;
		const detail = check.detail === undefined ? "" : ` — ${check.detail}`;
		process.stderr.write(`[bridge] ${check.level}: ${check.title}${detail}\n`);
	}
}

async function shutdown(): Promise<void> {
	record("bridge.shutdown.start");
	server.close();
	try {
		await pool.closeAll();
		record("bridge.shutdown.done");
	} finally {
		await log?.close();
	}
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
		void failStartup("http.listen", error.code);
		return;
	}
	if (error.code === "EACCES") {
		process.stderr.write(
			`[bridge] cannot listen on ${config.host}:${config.port}: ports below 1024 need privileges.\n`,
		);
		void failStartup("http.listen", error.code);
		return;
	}
	process.stderr.write(`[bridge] cannot listen on ${config.host}:${config.port}: ${error.message}\n`);
	void failStartup("http.listen", error.code);
});

server.listen(config.port, config.host, () => {
	const host = config.host.includes(":") ? `[${config.host}]` : config.host;
	const url = `http://${host}:${config.port}`;
	const ms = Math.round(performance.now() - startedAt);
	record("http.ready", { ms });
	process.stdout.write(
		`[bridge] HTTP ready at ${url} (${ms} ms) · workspace: ${config.cwd}\n`,
	);
	if (process.env.LITEPI_OPEN === "1") {
		const browserHost = host === "0.0.0.0" ? "127.0.0.1" : host === "[::]" ? "[::1]" : host;
		const browserUrl = `http://${browserHost}:${config.port}`;
		const opener = spawn(process.platform === "darwin" ? "open" : "xdg-open", [browserUrl], { stdio: "ignore" });
		const manual = () => process.stderr.write(`[bridge] could not open browser; visit ${browserUrl}\n`);
		opener.once("error", manual);
		opener.once("exit", (code) => { if (code !== 0) manual(); });
		opener.unref();
	}
	if (!config.startupOpenSession) {
		record("pi.startup.deferred");
		process.stdout.write("[pi] idle; starts when the console opens a session\n");
		return;
	}
	const piStartedAt = performance.now();
	process.stdout.write(`[pi] opening session in ${config.cwd}…\n`);
	void pool.open(config.cwd).then(
		() => process.stdout.write(`[pi] session ready (${Math.round(performance.now() - piStartedAt)} ms)\n`),
		error => {
			record("pi.startup.failed");
			process.stderr.write(`[pi] cannot open session in ${config.cwd}: ${String(error)}\n`);
		},
	);
});
