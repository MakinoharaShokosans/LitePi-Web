/**
 * Development: the bridge and Vite together, because they are two halves of one page.
 *
 * `vite` alone serves the UI and proxies `/api` to a bridge it does not start, so a plain
 * `vite` dev server answers every request with ECONNREFUSED until someone starts the bridge
 * in another terminal. That is a trap: the console looks broken rather than unstarted. This
 * script runs both, prints one URL, and stops both when either one dies or Ctrl-C arrives.
 *
 * No dependency: `spawn` with inherited stdio is enough, and SIGINT already reaches both
 * children because they share this process group.
 */

import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");

/**
 * Vite's binary, taken from the manifest the package manager laid out.
 *
 * `node_modules/vite` is a real directory under npm and a symlink into the store under
 * pnpm, and the `.bin` shim is a shell script rather than something `node` can run, so the
 * package's own `bin` field is the one path that works for both.
 */
function viteBin() {
	const packageDir = join(root, "node_modules", "vite");
	const manifest = JSON.parse(readFileSync(join(packageDir, "package.json"), "utf8"));
	const relative = typeof manifest.bin === "string" ? manifest.bin : manifest.bin.vite;
	return join(packageDir, relative);
}

/**
 * The port the bridge will listen on, from the same two places the bridge reads it, so the
 * printed URLs and the Vite proxy target are the real ones.
 */
function bridgePort() {
	const fromEnv = Number.parseInt(process.env.LITEPI_PORT ?? "", 10);
	if (Number.isFinite(fromEnv) && fromEnv > 0) return fromEnv;
	try {
		const file = JSON.parse(readFileSync(join(root, "litepi.config.json"), "utf8"));
		if (typeof file.port === "number" && Number.isInteger(file.port) && file.port > 0) return file.port;
	} catch {
		// No config file, or one the bridge will refuse anyway: its check says so.
	}
	return 4319;
}

const children = [];

function start(name, args, env = process.env) {
	const child = spawn(process.execPath, args, {
		cwd: root,
		stdio: "inherit",
		env,
	});
	children.push({ name, child });
	child.on("exit", (code, signal) => {
		// One half exiting means the page is broken; stop the other instead of leaving a
		// dev server that answers with proxy errors.
		if (stopping) return;
		stopping = true;
		process.stderr.write(`\n[dev] ${name} exited (${signal ?? `code ${code}`}); stopping the other half\n`);
		stopOthers(child);
		process.exitCode = code ?? 0;
	});
	return child;
}

let stopping = false;

function stopOthers(except) {
	for (const { child } of children) {
		if (child !== except && child.exitCode === null) child.kill("SIGTERM");
	}
}

process.on("SIGINT", () => {
	stopping = true;
	stopOthers(null);
});
process.on("SIGTERM", () => {
	stopping = true;
	stopOthers(null);
});

/** True when a bridge already answers there, so starting a second one would only fail. */
async function bridgeAnswers(port) {
	const signal = AbortSignal.timeout(1_000);
	const answer = await fetch(`http://127.0.0.1:${port}/api/health`, { signal }).catch(() => null);
	if (!answer?.ok) return false;
	const payload = await answer.json().catch(() => null);
	return payload?.ok === true;
}

const port = bridgePort();
if (await bridgeAnswers(port)) {
	process.stdout.write(`[dev] using the bridge already running on http://127.0.0.1:${port}\n`);
} else {
	process.stdout.write(`[dev] starting bridge on port ${port}…\n`);
	// The page is served by Vite on another port and its `/api` is forwarded here, so
	// `Origin` and `Host` disagree on every POST and the request guard refuses it. Naming
	// the dev origin is the narrow fix; production never sets this.
	start("bridge", ["server/main.ts"], {
		...process.env,
		LITEPI_ALLOW_ORIGINS:
			process.env.LITEPI_ALLOW_ORIGINS ?? "http://127.0.0.1:5174,http://localhost:5174",
	});
}

const startedAt = performance.now();
process.stdout.write("[dev] starting Vite on port 5174…\n");
start("vite", [viteBin()]);
const deadline = performance.now() + 60_000;
while (!stopping) {
	// Probe through Vite: the UI server and its bridge proxy must both be ready.
	if (await bridgeAnswers(5174) && !stopping) {
		process.stdout.write(`[dev] UI and API ready at http://127.0.0.1:5174 (${Math.round(performance.now() - startedAt)} ms)\n`);
		break;
	}
	if (stopping) break;
	if (performance.now() >= deadline) {
		process.stderr.write("[dev] UI/API still not ready after 60 s; check the bridge and Vite logs above\n");
		stopping = true;
		stopOthers(null);
		process.exitCode = 1;
		break;
	}
	await new Promise((resolve) => setTimeout(resolve, 200));
}
