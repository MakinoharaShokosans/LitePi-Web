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
}

/** The values the file may set; everything else comes from the environment. */
interface BridgeFile {
	host?: string;
	port?: number;
	password?: string;
	startup?: { openSession?: boolean };
	session?: { idleTimeoutMs?: number };
}

const DEFAULT_PORT = 4319;
const DEFAULT_CONFIG_PATH = join(import.meta.dirname, "..", "litepi.config.json");

/**
 * The file's values, or none when it is missing, unreadable or not an object. It is a
 * hand-edited local file, so a wrong value is ignored rather than fatal: the bridge must
 * still start with one bad line in it.
 */
export function readBridgeFile(path: string = DEFAULT_CONFIG_PATH): BridgeFile {
	let parsed: unknown;
	try {
		parsed = JSON.parse(readFileSync(path, "utf8"));
	} catch {
		return {};
	}
	if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return {};
	const record = parsed as Record<string, unknown>;
	const startup = typeof record.startup === "object" && record.startup !== null ? (record.startup as Record<string, unknown>) : {};
	const session = typeof record.session === "object" && record.session !== null ? (record.session as Record<string, unknown>) : {};
	return {
		...(typeof record.host === "string" && record.host.length > 0 ? { host: record.host } : {}),
		...(typeof record.port === "number" && Number.isInteger(record.port) && record.port > 0
			? { port: record.port }
			: {}),
		...(typeof record.password === "string" && record.password.length > 0 ? { password: record.password } : {}),
		...(typeof startup.openSession === "boolean" ? { startup: { openSession: startup.openSession } } : {}),
		...(typeof session.idleTimeoutMs === "number" && session.idleTimeoutMs >= 0
			? { session: { idleTimeoutMs: session.idleTimeoutMs } }
			: {}),
	};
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
export function resolvePiBin(env: NodeJS.ProcessEnv, agentDir: string): string {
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
	};
}
