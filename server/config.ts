/**
 * Bridge configuration: `litepi.config.json` next to this app, then the environment.
 *
 * The file exists so the settings that never change per run (which interface the bridge
 * listens on, which port) live in a file you edit once, instead of flags you retype on
 * every start. Environment variables still win, so a one-off run can override them.
 */

import { accessSync, constants, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";
import { describeJsonError } from "./http/json-error.ts";

export interface BridgeConfig {
	host: string;
	port: number;
	/** Password every browser must give before it may touch `/api/*`; absent means none. */
	password?: string;
	/** Working directory used when the console asks for no particular workspace. */
	cwd: string;
	/** Directory holding `sessions/`; mirrors pi's PI_CODING_AGENT_DIR. */
	agentDir: string;
	piBin: string;
	piArgs: string[];
	/** Built web assets; absent in dev, where Vite serves the UI itself. */
	webRoot: string;
	/** Bridge-owned state; kept in its own directory so pi's files are never touched. */
	stateFile: string;
	/** True when the workspace came from the environment rather than the state file. */
	cwdFromEnv: boolean;
	/** Start the resumed workspace's pi process at startup. Off by default: no agent until asked. */
	startupOpenSession: boolean;
	/** Idle milliseconds before a session's pi process is stopped; 0 never reclaims. */
	idleTimeoutMs: number;
	/** Origins allowed besides the bridge's own — a development proxy, normally empty. */
	allowOrigins: string[];
}

/** The values the file may set; everything else comes from the environment. */
interface BridgeFile {
	host?: string;
	port?: number;
	password?: string;
	startup?: { openSession?: boolean };
	session?: { idleTimeoutMs?: number };
	allowOrigins?: string[];
}

const DEFAULT_PORT = 4319;
const DEFAULT_CONFIG_PATH = join(import.meta.dirname, "..", "litepi.config.json");

/** What the config file turned out to contain, and what had to be ignored to use it. */
export interface BridgeFileRead {
	file: BridgeFile;
	/**
	 * Why the file cannot be used at all. A syntax error makes the bridge refuse to start:
	 * `host`, `port` and `password` would all silently fall back to their defaults, and a
	 * console that thinks it has a password while it does not is worse than one that stops.
	 */
	syntaxError?: string;
	/** Values that were ignored, and keys that are not part of the schema — a typo, usually. */
	notes: string[];
}

/** The keys this file may set; anything else is reported instead of being used. */
const FILE_KEYS = new Set(["host", "port", "password", "startup", "session"]);
const STARTUP_KEYS = new Set(["openSession"]);
const SESSION_KEYS = new Set(["idleTimeoutMs"]);

/**
 * Origins, normalized the way a browser writes them, or `null` for an entry that is not one.
 * The comparison in the request guard is against `URL.origin`, so `http://x:5174/` and
 * `http://x:5174` have to mean the same thing here too.
 */
function parseOrigins(values: readonly string[]): { origins: string[]; bad: string[] } {
	const origins: string[] = [];
	const bad: string[] = [];
	for (const value of values) {
		try {
			const url = new URL(value.trim());
			if (url.origin === "null" || !/^https?:$/.test(url.protocol)) bad.push(value);
			else origins.push(url.origin);
		} catch {
			bad.push(value);
		}
	}
	return { origins: [...new Set(origins)], bad };
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * The file's values plus a note for everything the bridge had to ignore.
 *
 * A hand-edited local file must not stop the console over one wrong value, so a *value*
 * is dropped and reported; only a file that is not JSON at all is fatal, because then no
 * value was read and the operator has no way to tell which settings took effect.
 */
export function readBridgeFileDetailed(path: string = DEFAULT_CONFIG_PATH): BridgeFileRead {
	let text: string;
	try {
		text = readFileSync(path, "utf8");
	} catch {
		return { file: {}, notes: [] };
	}
	let parsed: unknown;
	try {
		parsed = JSON.parse(text);
	} catch (error) {
		return { file: {}, notes: [], syntaxError: describeJsonError(text, error) };
	}
	if (!isRecord(parsed)) {
		return { file: {}, notes: [], syntaxError: "the file must contain a JSON object" };
	}

	const notes: string[] = [];
	for (const key of Object.keys(parsed)) {
		if (!FILE_KEYS.has(key)) notes.push(`ignored unknown key "${key}" in litepi.config.json`);
	}

	const host = parsed.host;
	if (host !== undefined && (typeof host !== "string" || host.length === 0)) {
		notes.push('ignored "host": expected a non-empty string such as "127.0.0.1"');
	}
	const port = parsed.port;
	const portOk = typeof port === "number" && Number.isInteger(port) && port > 0 && port <= 65535;
	if (port !== undefined && !portOk) {
		notes.push(`ignored "port": expected an integer between 1 and 65535, got ${JSON.stringify(port)}`);
	}
	const password = parsed.password;
	if (password !== undefined && typeof password !== "string") {
		notes.push('ignored "password": expected a string of 4-8 letters and digits');
	}

	const startupRaw = parsed.startup;
	const startup = isRecord(startupRaw) ? startupRaw : undefined;
	if (startupRaw !== undefined && startup === undefined) {
		notes.push('ignored "startup": expected an object such as { "openSession": false }');
	}
	if (startup !== undefined) {
		for (const key of Object.keys(startup)) {
			if (!STARTUP_KEYS.has(key)) notes.push(`ignored unknown key "startup.${key}" in litepi.config.json`);
		}
		if (startup.openSession !== undefined && typeof startup.openSession !== "boolean") {
			notes.push('ignored "startup.openSession": expected true or false');
		}
	}

	const allowRaw = parsed.allowOrigins;
	let allowOrigins: string[] | undefined;
	if (allowRaw !== undefined) {
		if (!Array.isArray(allowRaw) || !allowRaw.every((entry) => typeof entry === "string")) {
			notes.push('ignored "allowOrigins": expected an array of origins such as ["http://127.0.0.1:5174"]');
		} else {
			const parsedOrigins = parseOrigins(allowRaw);
			for (const entry of parsedOrigins.bad) {
				notes.push(`ignored "allowOrigins" entry ${JSON.stringify(entry)}: expected an http(s) origin`);
			}
			allowOrigins = parsedOrigins.origins;
		}
	}

	const sessionRaw = parsed.session;
	const session = isRecord(sessionRaw) ? sessionRaw : undefined;
	if (sessionRaw !== undefined && session === undefined) {
		notes.push('ignored "session": expected an object such as { "idleTimeoutMs": 3600000 }');
	}
	if (session !== undefined) {
		for (const key of Object.keys(session)) {
			if (!SESSION_KEYS.has(key)) notes.push(`ignored unknown key "session.${key}" in litepi.config.json`);
		}
		const idle = session.idleTimeoutMs;
		if (idle !== undefined && (typeof idle !== "number" || !Number.isFinite(idle) || idle < 0)) {
			notes.push('ignored "session.idleTimeoutMs": expected 0 or a positive number of milliseconds');
		}
	}

	return {
		file: {
			...(typeof host === "string" && host.length > 0 ? { host } : {}),
			...(portOk ? { port: port as number } : {}),
			...(typeof password === "string" && password.length > 0 ? { password } : {}),
			...(startup !== undefined && typeof startup.openSession === "boolean"
				? { startup: { openSession: startup.openSession } }
				: {}),
			...(session !== undefined && typeof session.idleTimeoutMs === "number" && session.idleTimeoutMs >= 0
				? { session: { idleTimeoutMs: session.idleTimeoutMs } }
				: {}),
			...(allowOrigins !== undefined ? { allowOrigins } : {}),
		},
		notes,
	};
}

/** The values alone, for callers that do not report on the file. */
export function readBridgeFile(path: string = DEFAULT_CONFIG_PATH): BridgeFile {
	return readBridgeFileDetailed(path).file;
}

function isExecutable(filePath: string): boolean {
	try {
		accessSync(filePath, constants.X_OK);
		return true;
	} catch {
		return false;
	}
}

/**
 * Resolves the `pi` executable: explicit `LITEPI_PI_BIN` wins, then `pi` on PATH,
 * then the standard managed-install locations so GUI/service launches still find it.
 */
function resolvePiBin(env: NodeJS.ProcessEnv, agentDir: string): string {
	if (typeof env.LITEPI_PI_BIN === "string" && env.LITEPI_PI_BIN.trim().length > 0) {
		return env.LITEPI_PI_BIN.trim();
	}
	const pathDirs = (env.PATH ?? "").split(delimiter).filter((dir) => dir.length > 0);
	for (const dir of pathDirs) {
		const candidate = join(dir, "pi");
		if (isExecutable(candidate)) return candidate;
	}
	for (const candidate of [join(homedir(), ".local", "bin", "pi"), join(agentDir, "bin", "pi")]) {
		if (isExecutable(candidate)) return candidate;
	}
	return "pi";
}

export function loadConfig(
	env: NodeJS.ProcessEnv = process.env,
	file: BridgeFile = readBridgeFile(),
): BridgeConfig {
	const port = Number.parseInt(env.LITEPI_PORT ?? "", 10);
	const agentDir = env.PI_CODING_AGENT_DIR ?? join(homedir(), ".pi", "agent");
	const password = env.LITEPI_PASSWORD ?? file.password;
	const idleTimeoutMs = Number.parseInt(env.LITEPI_IDLE_TIMEOUT_MS ?? "", 10);
	return {
		host: env.LITEPI_HOST ?? file.host ?? "127.0.0.1",
		port: Number.isFinite(port) && port > 0 ? port : (file.port ?? DEFAULT_PORT),
		...(password !== undefined && password.length > 0 ? { password } : {}),
		cwd: env.LITEPI_CWD ?? process.cwd(),
		agentDir,
		piBin: resolvePiBin(env, agentDir),
		piArgs: (env.LITEPI_PI_ARGS ?? "").split(/\s+/).filter((arg) => arg.length > 0),
		webRoot: join(import.meta.dirname, "..", "dist", "web"),
		stateFile: env.LITEPI_STATE_FILE ?? join(agentDir, "litepi-web", "workspaces.json"),
		cwdFromEnv: env.LITEPI_CWD !== undefined,
		startupOpenSession: env.LITEPI_STARTUP_OPEN === "1" || file.startup?.openSession === true,
		idleTimeoutMs:
			Number.isFinite(idleTimeoutMs) && idleTimeoutMs >= 0 ? idleTimeoutMs : (file.session?.idleTimeoutMs ?? 3_600_000),
		// The environment wins as a whole, the way the other settings work: one place to look.
		allowOrigins: parseOrigins(
			env.LITEPI_ALLOW_ORIGINS !== undefined
				? env.LITEPI_ALLOW_ORIGINS.split(",").filter((entry) => entry.trim().length > 0)
				: (file.allowOrigins ?? []),
		).origins,
	};
}

/** A console password is typed on a phone's keyboard, so it stays short and alphanumeric. */
const PASSWORD_MIN = 4;
const PASSWORD_MAX = 8;
const PASSWORD_SHAPE = /^[A-Za-z0-9]+$/;

/** A wildcard bind accepts the machine's every address, so it needs a password. */
export function isWildcardHost(host: string): boolean {
	return host === "0.0.0.0" || host === "::" || host === "[::]";
}

/**
 * Why this configuration cannot start, or `null` when it may.
 *
 * Returning a reason instead of silently tightening the bind is deliberate: a bridge that
 * quietly stays local looks like a broken phone connection, not like a missing password.
 */
export function startupProblem(host: string, password: string | undefined): string | null {
	if (password !== undefined && password.length > 0) {
		if (password.length < PASSWORD_MIN || password.length > PASSWORD_MAX) {
			return `password must be ${PASSWORD_MIN}-${PASSWORD_MAX} characters (got ${password.length})`;
		}
		if (!PASSWORD_SHAPE.test(password)) return "password may only contain letters and digits";
	}
	if (isWildcardHost(host) && (password === undefined || password.length === 0)) {
		return [
			`refusing to listen on ${host} without a password: anyone on the network could drive pi as you.`,
			'  set "password" in litepi.config.json (or LITEPI_PASSWORD), or',
			'  set "host" to 127.0.0.1 to keep the console on this machine.',
		].join("\n");
	}
	return null;
}
