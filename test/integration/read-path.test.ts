/**
 * What a read path may and may not do.
 *
 * Two rules of the bridge are invisible in the UI and expensive when broken: nothing a GET
 * reaches starts a pi process, and a request the bridge must refuse is refused before the pool
 * is touched. Both were broken in the read and prompt paths — a telemetry refresh spawned a
 * 200–450 MB child, and a prompt with a missing attachment left one running for the idle hour —
 * so they are pinned here against a pool that throws if it is reached.
 */

import { mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import * as api from "../../server/http/routes.ts";
import { HttpError } from "../../server/http/http-error.ts";
import { SessionPool } from "../../server/runtime/session-pool.ts";

const FAKE_PI = join(import.meta.dirname, "..", "support", "fixtures", "fake-pi.mjs");

const scratch: string[] = [];
afterEach(() => {
	for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function temp(prefix: string): string {
	const dir = mkdtempSync(join(tmpdir(), prefix));
	scratch.push(dir);
	return dir;
}

/** A context whose process pool must never be asked to start anything. */
function unspawnable() {
	return {
		config: {
			agentDir: "/nonexistent",
			port: 1,
			host: "127.0.0.1",
			cwd: "/w",
			piBin: "pi",
			piArgs: [],
			stateFile: "",
		},
		pool: {
			open: () => {
				throw new Error("this request must not start a process");
			},
			get: () => undefined,
			liveIn: () => undefined,
		},
		preflight: () => Promise.resolve({}),
	} as unknown as api.BridgeContext;
}

async function failure(run: () => Promise<unknown>): Promise<HttpError> {
	const error = await run().then(
		() => null,
		(caught: unknown) => caught,
	);
	if (!(error instanceof HttpError)) throw new Error(`expected an HttpError, got ${String(error)}`);
	return error;
}

describe("the read path", () => {
	it("answers about a session with a process, and reports a conflict when there is none", async () => {
		// The refresh button used to reach `pool.open` here, which started pi for a session the
		// bridge had just painted from disk.
		const error = await failure(() => api.sessionState(unspawnable(), { cwd: "/w", session: "/w/s.jsonl", body: {} }));
		expect(error.status).toBe(409);
		expect(error.message).toBe("that session has no process");
	});
});

describe("a prompt that cannot be delivered", () => {
	it("refuses a missing attachment without starting a process", async () => {
		const cwd = temp("litepi-read-");
		const error = await failure(() =>
			api.prompt(unspawnable(), { cwd, body: { message: "read this", files: ["gone.md"] } }),
		);
		expect(error.status).toBe(404);
		expect(error.message).toBe("no such file: gone.md");
	});
});

describe("the spawn path", () => {
	it("refuses a session file outside the session tree", async () => {
		const root = temp("litepi-spawn-");
		const agentDir = join(root, "agent");
		const project = join(root, "project");
		mkdirSync(agentDir, { recursive: true });
		mkdirSync(project, { recursive: true });
		const pool = new SessionPool({
			piBin: process.execPath,
			piArgs: [FAKE_PI],
			stateFile: join(root, "state.json"),
			agentDir,
		});
		process.env.FAKE_PI_DIR = agentDir;
		try {
			// `pi --session` is argv: a path the browser named here would let pi read and append
			// to any file the bridge can reach.
			const error = await failure(() => pool.open(project, join(project, "notes.jsonl")));
			expect(error.status).toBe(403);
			expect(error.message).toContain("not a session file");
			expect(await failure(() => pool.open(project, join(agentDir, "auth.json"))).then((it) => it.status)).toBe(403);
		} finally {
			await pool.closeAll();
		}
	});

	it("starts one process for two clicks on the same session", async () => {
		const root = temp("litepi-spawn-");
		const agentDir = join(root, "agent");
		const project = join(root, "project");
		mkdirSync(join(agentDir, "sessions", "p"), { recursive: true });
		mkdirSync(project, { recursive: true });
		const session = join(agentDir, "sessions", "p", "s.jsonl");
		const pool = new SessionPool({
			piBin: process.execPath,
			piArgs: [FAKE_PI],
			stateFile: join(root, "state.json"),
			agentDir,
		});
		process.env.FAKE_PI_DIR = agentDir;
		try {
			// The "already open" check ran before three awaits, and `spawn` registers the entry
			// only at its end: both clicks missed and two pi processes wrote one transcript.
			const [first, second] = await Promise.all([pool.open(project, session), pool.open(project, session)]);
			expect(second).toBe(first);
			expect(pool.list().reduce((count, workspace) => count + workspace.sessions.length, 0)).toBeLessThanOrEqual(2);
		} finally {
			await pool.closeAll();
		}
	});
});

describe("a provider write", () => {
	it("tells every tab that the config changed", async () => {
		const agentDir = temp("litepi-providers-");
		const notified: unknown[] = [];
		const context = {
			config: {
				agentDir,
				port: 1,
				host: "127.0.0.1",
				cwd: "/w",
				piBin: "pi",
				piArgs: [],
				stateFile: "",
			},
			pool: {
				get: () => undefined,
				notify: (event: unknown) => notified.push(event),
			},
			preflight: () => Promise.resolve({}),
		} as unknown as api.BridgeContext;
		// `config_changed` was a declared frame nothing emitted, so another tab kept showing the
		// credential and catalogue it had read before the write.
		await api.saveProviderKeyConfig(context, { cwd: "/w", body: { provider: "openai", key: "sk-test" } });
		expect(notified).toEqual([{ type: "config_changed" }]);
	});
});
