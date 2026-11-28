/**
 * The session pool: one pi process per session file, never one per directory.
 *
 * The behaviour these tests protect is the reason the pool is keyed by session: a
 * browser that opens another session must not stop, abort or replace the one it left.
 */

import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SessionPool } from "../server/session-pool.ts";

/** The fixture's bin is node itself, with the fake pi as its only argument. */
const FAKE_PI = join(import.meta.dirname, "fixtures", "fake-pi.mjs");

interface Bench {
	root: string;
	agentDir: string;
	project: string;
	log: string;
	pool: SessionPool;
}

let bench: Bench | undefined;

function start(): Bench {
	const root = mkdtempSync(join(tmpdir(), "pi-web-pool-"));
	const agentDir = join(root, "agent");
	const project = join(root, "project");
	const log = join(root, "commands.log");
	mkdirSync(agentDir, { recursive: true });
	mkdirSync(project, { recursive: true });
	const pool = new SessionPool({
		piBin: process.execPath,
		piArgs: [FAKE_PI],
		stateFile: join(root, "state.json"),
		agentDir,
	});
	// The fixture writes its own identity files here, and logs every command it receives.
	process.env.FAKE_PI_DIR = agentDir;
	process.env.FAKE_PI_LOG = log;
	return { root, agentDir, project, log, pool };
}

/** Every command the fixture received, in order. */
function commands(log: string): string[] {
	try {
		return readFileSync(log, "utf8").split("\n").filter((line) => line.length > 0);
	} catch {
		return [];
	}
}

function identitySessions(agentDir: string): string[] {
	return readdirSync(agentDir)
		.filter((name) => name.endsWith(".identity"))
		.map((name) => readFileSync(join(agentDir, name), "utf8"));
}

beforeEach(() => {
	bench = start();
});

afterEach(async () => {
	await bench?.pool.closeAll();
	if (bench !== undefined) rmSync(bench.root, { recursive: true, force: true });
	bench = undefined;
});

describe("opening sessions", () => {
	it("reuses one process per session file", async () => {
		const { pool, project } = bench!;
		const first = await pool.open(project);
		const again = await pool.open(project, first.sessionFile);

		expect(again).toBe(first);
		expect(identitySessions(bench!.agentDir)).toHaveLength(1);
	});

	it("continues the newest session instead of starting a conversation per open", async () => {
		const { pool, project } = bench!;
		const first = await pool.open(project);
		const second = await pool.open(project);

		expect(second.sessionFile).toBe(first.sessionFile);
		expect(identitySessions(bench!.agentDir)).toHaveLength(1);
	});

	it("keeps a second session's process alive while the first is looked at", async () => {
		const { pool, project } = bench!;
		const a = await pool.open(project);
		const b = await pool.fresh(project);

		expect(b.sessionFile).not.toBe(a.sessionFile);
		expect(pool.get(a.sessionFile)).toBe(a);
		// Both children are still addressable, which is the whole point of the layout.
		expect(await a.pi.send<{ sessionFile: string }>({ type: "get_state" })).toMatchObject({
			sessionFile: a.sessionFile,
		});
		expect(await b.pi.send<{ sessionFile: string }>({ type: "get_state" })).toMatchObject({
			sessionFile: b.sessionFile,
		});
	});

	it("never asks pi to replace a session inside a process", async () => {
		const { pool, project, log } = bench!;
		const a = await pool.open(project);
		const b = await pool.fresh(project);
		await pool.open(project, a.sessionFile);
		await pool.open(project, b.sessionFile);

		const sent = commands(log);
		expect(sent).not.toContain("switch_session");
		expect(sent).not.toContain("new_session");
	});

	it("starts a new conversation in a process of its own", async () => {
		const { pool, project } = bench!;
		const a = await pool.open(project);
		await a.pi.send({ type: "prompt", message: "keep going" });
		const b = await pool.fresh(project);

		expect(b.sessionFile).not.toBe(a.sessionFile);
		// A's turn was not aborted: only B's process exists besides A, nothing aborted A.
		expect(commands(bench!.log)).not.toContain("abort");
	});
});

describe("session lifetime", () => {
	it("stops only the session that was closed", async () => {
		const { pool, project } = bench!;
		const a = await pool.open(project);
		const b = await pool.fresh(project);

		await pool.close(a.sessionFile);

		expect(pool.get(a.sessionFile)).toBeUndefined();
		expect(pool.get(b.sessionFile)).toBe(b);
	});

	it("brings a closed session back from its file", async () => {
		const { pool, project } = bench!;
		const a = await pool.open(project);
		await pool.close(a.sessionFile);
		const reopened = await pool.open(project, a.sessionFile);

		expect(reopened.sessionFile).toBe(a.sessionFile);
		expect(reopened).not.toBe(a);
	});

	it("stops every session of a workspace but keeps the directory", async () => {
		const { pool, project } = bench!;
		await pool.open(project);
		await pool.fresh(project);

		await pool.closeWorkspace(project);

		expect(pool.list()).toEqual([{ cwd: project, name: "project", busy: false, running: false, sessions: [] }]);
	});

	it("drops a process that exits on its own", async () => {
		const { pool, project } = bench!;
		const a = await pool.open(project);
		await a.pi.send({ type: "exit" }).catch(() => undefined);

		await new Promise((resolve) => setTimeout(resolve, 150));
		expect(pool.get(a.sessionFile)).toBeUndefined();
	});
});

describe("the workspace list", () => {
	it("reports every live session of a directory", async () => {
		const { pool, project } = bench!;
		const a = await pool.open(project);
		const b = await pool.fresh(project);

		const [workspace] = pool.list();
		expect(workspace).toMatchObject({ cwd: project, running: true, busy: false });
		expect(workspace?.sessions.map((session) => session.path).sort()).toEqual([a.sessionFile, b.sessionFile].sort());
	});

	it("dates a session with no file from its process start", async () => {
		const { pool, project } = bench!;
		const before = Date.now();
		const a = await pool.open(project);

		const [workspace] = pool.list();
		const live = workspace?.sessions.find((session) => session.path === a.sessionFile);
		expect(live?.startedAt).toBeGreaterThanOrEqual(before);
		expect(live?.startedAt).toBeLessThanOrEqual(Date.now());
	});

	it("reports a background session's spend once its turn ends", async () => {
		const { pool, project } = bench!;
		const a = await pool.open(project);

		// The fixture answers get_session_stats; the pool reads it at every turn boundary,
		// so a session nobody is looking at still shows what it cost.
		await a.pi.send({ type: "prompt", message: "run" });
		await vi.waitFor(() => {
			const [workspace] = pool.list();
			expect(workspace?.sessions[0]?.usage).toEqual({ tokens: 0, cost: 0 });
		});
	});

	it("marks the session that is mid-turn busy, not its neighbours", async () => {
		const { pool, project } = bench!;
		const a = await pool.open(project);
		const b = await pool.fresh(project);

		const events: string[] = [];
		pool.onEvent((session, event) => {
			if (event.type === "agent_start" || event.type === "agent_settled") events.push(`${session.sessionFile}:${event.type}`);
		});
		await a.pi.send({ type: "prompt", message: "run" });
		await new Promise((resolve) => setTimeout(resolve, 60));

		const [workspace] = pool.list();
		const busy = workspace?.sessions.filter((session) => session.busy).map((session) => session.path) ?? [];
		expect(busy).toEqual([a.sessionFile]);
		expect(events.every((entry) => entry.startsWith(a.sessionFile))).toBe(true);
		expect(pool.get(b.sessionFile)).toBe(b);
	});
});
