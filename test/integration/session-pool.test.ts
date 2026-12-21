/**
 * The session pool: one pi process per session file, never one per directory.
 *
 * The behaviour these tests protect is the reason the pool is keyed by session: a
 * browser that opens another session must not stop, abort or replace the one it left.
 */

import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "../../server/http/routes.ts";
import { DEFAULT_MAX_LIVE, SessionPool } from "../../server/runtime/session-pool.ts";
import { readState, writeState } from "../../server/store.ts";
import { awaitingNextTurn } from "../../web/src/features/stream/turn/turnFacts.ts";
import { turnsFromMessages } from "../../web/src/state/transcript/wire.ts";
import { consoleReducer, initialState } from "../../web/src/state/console-store.tsx";

/** The fixture's bin is node itself, with the fake pi as its only argument. */
const FAKE_PI = join(import.meta.dirname, "..", "support", "fixtures", "fake-pi.mjs");

interface Bench {
	root: string;
	agentDir: string;
	project: string;
	log: string;
	pool: SessionPool;
}

let bench: Bench | undefined;

function start(): Bench {
	const root = mkdtempSync(join(tmpdir(), "litepi-pool-"));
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
	// The state file is written as `<path>.<pid>.tmp` and renamed into place, so a write that was
	// queued rather than awaited can land mid-removal and leave a directory `rmdir` then refuses.
	// Retrying is the removal's own answer to that race; it is not a weaker assertion.
	if (bench !== undefined) rmSync(bench.root, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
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

describe("the live process limit", () => {
	it("is six processes, the number a working set needs and memory tolerates", () => {
		expect(DEFAULT_MAX_LIVE).toBe(6);
	});

	/** A pool of its own, so the cap can be two without disturbing the bench's pool. */
	function capped(maxLive: number): SessionPool {
		return new SessionPool({
			piBin: process.execPath,
			piArgs: [FAKE_PI],
			stateFile: join(bench!.root, `state-capped-${maxLive}.json`),
			agentDir: bench!.agentDir,
			maxLive,
		});
	}

	it("stops the least recently used idle process instead of growing without bound", async () => {
		const pool = capped(2);
		const first = await pool.fresh(bench!.project);
		const second = await pool.fresh(bench!.project);
		const third = await pool.fresh(bench!.project);

		await vi.waitFor(() => expect(pool.get(first.sessionFile)).toBeUndefined(), { timeout: 15_000 });
		expect(pool.get(second.sessionFile)).toBe(second);
		expect(pool.get(third.sessionFile)).toBe(third);

		// Nothing is lost: the file is the archive, so the evicted session opens again.
		const again = await pool.open(bench!.project, first.sessionFile);
		expect(again.sessionFile).toBe(first.sessionFile);
		await pool.closeAll();
	});

	it("never stops a process that is mid-turn, even when the limit is reached", async () => {
		process.env.FAKE_PI_TICK_MS = "600";
		const pool = capped(1);
		try {
			const first = await pool.fresh(bench!.project);
			await first.pi.send({ type: "prompt", message: "hold the turn open" });
			// `busy` is pi's word, arriving as an event, so the test waits for it rather than assuming it.
			await vi.waitFor(() => expect(pool.list()[0]?.busy).toBe(true), { timeout: 15_000 });

			const second = await pool.fresh(bench!.project);
			// Over the limit, but the only candidate is the one running: it is left running.
			expect(pool.get(first.sessionFile)).toBe(first);
			expect(pool.get(second.sessionFile)).toBe(second);
		} finally {
			delete process.env.FAKE_PI_TICK_MS;
			await pool.closeAll();
		}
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

		// Wait for the pool to notice, not for a duration: a fixed sleep is a guess about how
		// fast the machine is, and the guess is what makes a suite fail on a loaded runner.
		await vi.waitFor(() => expect(pool.get(a.sessionFile)).toBeUndefined(), { timeout: 15_000 });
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
		await vi.waitFor(() => expect(events.some((entry) => entry.endsWith(":agent_start"))).toBe(true), { timeout: 15_000 });

		const [workspace] = pool.list();
		const busy = workspace?.sessions.filter((session) => session.busy).map((session) => session.path) ?? [];
		expect(busy).toEqual([a.sessionFile]);
		expect(events.every((entry) => entry.startsWith(a.sessionFile))).toBe(true);
		expect(pool.get(b.sessionFile)).toBe(b);
	});
});

// ---------------------------------------------------------------------------
// Read-only paint: a bridge context as `main.ts` builds one, plus stored sessions
// ---------------------------------------------------------------------------

/** The context `main.ts` passes to every route, around this bench's pool. */
function contextOf(bench: Bench, pool: SessionPool = bench.pool): api.BridgeContext {
	return {
		config: {
			host: "127.0.0.1",
			port: 4319,
			cwd: bench.project,
			agentDir: bench.agentDir,
			piBin: process.execPath,
			piArgs: [FAKE_PI],
			allowOrigins: [],
			webRoot: bench.root,
			stateFile: join(bench.root, "state.json"),
			cwdFromEnv: false,
			startupOpenSession: false,
			idleTimeoutMs: 3_600_000,
		},
		pool,
		// These tests are about sessions; the startup check has its own file.
		preflight: async () => ({ ok: true, ranAt: "2026-01-01T00:00:00.000Z", durationMs: 0, checks: [], changes: [], unmounted: [] }),
	};
}

function sessionLine(cwd: string, id: string): string {
	return JSON.stringify({ type: "session", id, timestamp: "2026-01-01T00:00:00.000Z", cwd });
}

function messageLine(role: string, text: string, seconds: number): string {
	const at = new Date(Date.UTC(2026, 0, 1, 0, 0, seconds)).toISOString();
	return JSON.stringify({ type: "message", id: `m${seconds}`, timestamp: at, message: { role, content: text, timestamp: Date.parse(at) } });
}

/** Writes one session file into the agent's session tree and returns its path. */
function writeSessionFile(bench: Bench, name: string, cwd: string, entries: string[]): string {
	const dir = join(bench.agentDir, "sessions", "proj");
	mkdirSync(dir, { recursive: true });
	const path = join(dir, name);
	writeFileSync(path, `${[sessionLine(cwd, name.replace(/\.jsonl$/, "")), ...entries].join("\n")}\n`);
	return path;
}

/** A failed route call, so a status can be asserted. */
async function failure(run: () => Promise<unknown>): Promise<{ status?: number }> {
	const caught = await run().then(
		() => null,
		(error: unknown) => error,
	);
	if (caught === null) throw new Error("expected the request to fail");
	return caught as { status?: number };
}

describe("the idle budget a pool starts with", () => {
	it("reclaims a process after an hour with no work, when no budget was given", async () => {
		// The sweeper is an interval, so it has to be created *under* the fake clock to be
		// driven by it. Nothing else is faked: the child process and the request timeouts are
		// real, which is the only way this stays a test of the budget rather than of a timer.
		vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
		const pool = new SessionPool({
			piBin: process.execPath,
			piArgs: [FAKE_PI],
			stateFile: join(bench!.root, "idle-state.json"),
			agentDir: bench!.agentDir,
		});
		try {
			const opened = await pool.open(bench!.project);
			expect(pool.get(opened.sessionFile)).toBe(opened);

			await vi.advanceTimersByTimeAsync(59 * 60 * 1000);
			expect(pool.get(opened.sessionFile)).toBe(opened);

			await vi.advanceTimersByTimeAsync(2 * 60 * 1000);
			expect(pool.get(opened.sessionFile)).toBeUndefined();
		} finally {
			await pool.closeAll();
			vi.useRealTimers();
		}
	});
});

describe("read-only bootstrap", () => {
	it("paints a stored session from its file and starts no pi process", async () => {
		const path = writeSessionFile(bench!, "s1.jsonl", bench!.project, [
			messageLine("user", "what changed?", 1),
			messageLine("assistant", "the parser", 2),
		]);

		const payload = await api.bootstrap(contextOf(bench!), bench!.project);

		expect(payload.process).toBe("stopped");
		expect(payload.state).toMatchObject({ sessionFile: path, sessionId: "s1", isStreaming: false, messageCount: 2 });
		expect(payload.messages.map((message) => message.role)).toEqual(["user", "assistant"]);
		expect(payload.stats).toMatchObject({ sessionFile: path, totalMessages: 2, userMessages: 1, assistantMessages: 1 });
		// Nothing was spawned: no child reported an identity, no command was sent, no entry exists.
		expect(identitySessions(bench!.agentDir)).toEqual([]);
		expect(commands(bench!.log)).toEqual([]);
		expect(bench!.pool.get(path)).toBeUndefined();
	});

	// 30 is the number the console pages a long conversation by, so it is asserted as a
	// number: a suite that paged by `PAGE_SIZE` would follow the constant wherever it went.
	it("paints the newest five turns of a 45-message session and says there is more", async () => {
		// Each line here is its own turn, so five turns is five messages.
		const entries = Array.from({ length: 45 }, (_, index) => messageLine("user", `m${index}`, index + 1));
		const path = writeSessionFile(bench!, "long.jsonl", bench!.project, entries);

		const payload = await api.bootstrap(contextOf(bench!), bench!.project, path);

		expect(payload.messages).toHaveLength(5);
		expect(payload.hasMore).toBe(true);
		expect(payload.oldestOffset).toBe(40);
		expect(payload.turnOffset).toBe(40);
	});

	it("refuses a page that ends past the transcript, instead of handing back the same one", async () => {
		const entries = Array.from({ length: 45 }, (_, index) => messageLine("user", `m${index}`, index + 1));
		const path = writeSessionFile(bench!, "long.jsonl", bench!.project, entries);
		const ask = (body: Record<string, string>) =>
			api.messagePage(contextOf(bench!), { cwd: bench!.project, session: path, body });

		// 45 messages: a page ending at 46 does not exist, and 999 is the same mistake louder.
		for (const before of ["46", "999"]) {
			const error = await ask({ before, limit: "30" }).then(
				() => null,
				(caught: unknown) => caught as { status: number; message: string },
			);
			expect(error?.status).toBe(400);
			expect(error?.message).toContain("between 0 and 45");
		}
	});

	it("refuses a parameter that is not a whole number", async () => {
		const entries = Array.from({ length: 45 }, (_, index) => messageLine("user", `m${index}`, index + 1));
		const path = writeSessionFile(bench!, "long.jsonl", bench!.project, entries);
		const ask = (body: Record<string, string>) =>
			api.messagePage(contextOf(bench!), { cwd: bench!.project, session: path, body });

		const bodies: Record<string, string>[] = [
			{ before: "abc", turns: "5" },
			{ before: "1.5", turns: "5" },
			{ before: "45", turns: "0" },
			{ before: "45", turns: "-3" },
		];
		for (const body of bodies) {
			const error = await ask(body).then(
				() => null,
				(caught: unknown) => caught as { status: number },
			);
			expect(error?.status, JSON.stringify(body)).toBe(400);
		}

		// A turn count nobody asked for is clamped, because the clamp is the documented policy.
		const clamped = await ask({ before: "45", turns: "999" });
		expect(clamped.messages).toHaveLength(20);
		expect(clamped.oldestOffset).toBe(25);
	});

	it("paints the session that has a process when the request names none", async () => {
		const older = writeSessionFile(bench!, "old.jsonl", bench!.project, [messageLine("user", "old", 1)]);
		const newer = writeSessionFile(bench!, "new.jsonl", bench!.project, [messageLine("user", "new", 1)]);
		await bench!.pool.rememberSession(bench!.project, newer);

		// A refresh names no session: the running conversation must win over the remembered
		// file, or the console would paint a stopped view of a session that is busy.
		const live = await bench!.pool.open(bench!.project, older);
		const painted = await api.bootstrap(contextOf(bench!), bench!.project);
		expect(painted.process).toBe("running");
		expect(painted.state?.sessionFile).toBe(live.sessionFile);
	});

	it("offers the command list of the last process that answered", async () => {
		const path = writeSessionFile(bench!, "s1.jsonl", bench!.project, [messageLine("user", "hi", 1)]);

		// Nothing has run yet, so there is nothing to offer and the composer stays quiet.
		const cold = await api.bootstrap(contextOf(bench!), bench!.project, path);
		expect(cold.commands).toEqual([]);

		const live = await bench!.pool.open(bench!.project, path);
		await api.bootstrap(contextOf(bench!), bench!.project, live.sessionFile);
		await bench!.pool.close(live.sessionFile);

		// A stopped session still has no process, but the machine's configuration is known.
		const warm = await api.bootstrap(contextOf(bench!), bench!.project, path);
		expect(warm.process).toBe("stopped");
		expect(warm.commands.map((command) => command.name)).toEqual(["demo"]);
		expect(warm.thinkingLevels).toEqual(["off"]);
	});

	it("returns the empty state for a directory with no session", async () => {
		const payload = await api.bootstrap(contextOf(bench!), bench!.project);

		expect(payload.state).toBeNull();
		expect(payload.process).toBe("stopped");
		expect(payload.messages).toEqual([]);
		expect(payload.stats.totalMessages).toBe(0);
		expect(identitySessions(bench!.agentDir)).toEqual([]);
	});

	it("paints a session that has a process without starting a second one", async () => {
		const live = await bench!.pool.open(bench!.project);

		const payload = await api.bootstrap(contextOf(bench!), bench!.project, live.sessionFile);

		expect(payload.process).toBe("running");
		expect(payload.state?.sessionFile).toBe(live.sessionFile);
		expect(identitySessions(bench!.agentDir)).toHaveLength(1);
	});

	it("draws a session the same way from its file and from its process", async () => {
		const entries: string[] = [];
		for (let turn = 0; turn < 6; turn += 1) {
			entries.push(messageLine("user", `q${turn}`, turn * 2 + 1));
			entries.push(messageLine("assistant", `a${turn}`, turn * 2 + 2));
		}
		const path = writeSessionFile(bench!, "agree.jsonl", bench!.project, entries);

		const stopped = await api.bootstrap(contextOf(bench!), bench!.project, path);
		const live = await bench!.pool.open(bench!.project, path);
		const running = await api.bootstrap(contextOf(bench!), bench!.project, live.sessionFile);

		// The console keys every row by the turn it belongs to, so two paints of one session that
		// disagree re-key every row — and a re-keyed row is a new row, which replays its entrance
		// animation. That is what made the conversation above a send look like it started moving.
		const drawn = (payload: typeof stopped): unknown[] =>
			turnsFromMessages(payload.messages, payload.compactions, payload.turnOffset, payload.oldestOffset).map(
				(turn) => ({ id: turn.id, index: turn.index, prompt: turn.userPrompt, entries: turn.entries.length }),
			);

		expect(drawn(running)).toEqual(drawn(stopped));
		expect(running.turnOffset).toBe(stopped.turnOffset);
		expect(running.oldestOffset).toBe(stopped.oldestOffset);
		expect(commands(bench!.log)).toContain("get_entries");
		expect(commands(bench!.log)).not.toContain("get_messages");
	});

	it("places a live session's fold where the log put it, not at the top of it", async () => {
		const entries: string[] = [];
		for (let turn = 0; turn < 3; turn += 1) {
			entries.push(messageLine("user", `q${turn}`, turn * 2 + 1));
			entries.push(messageLine("assistant", `a${turn}`, turn * 2 + 2));
		}
		const path = writeSessionFile(bench!, "seams.jsonl", bench!.project, entries);
		// The fixture writes its fold after the six messages, so the log states its position:
		// counting messages off timestamps instead put every seam at the top of the page.
		process.env.FAKE_PI_COMPACTION = "1";
		try {
			const live = await bench!.pool.open(bench!.project, path);

			const payload = await api.bootstrap(contextOf(bench!), bench!.project, live.sessionFile);

			expect(payload.compactions).toHaveLength(1);
			expect(payload.compactions[0]).toMatchObject({ offset: 6, tokensBefore: 1200 });
		} finally {
			delete process.env.FAKE_PI_COMPACTION;
		}
	});

	it("pages a live session from its entry log, not from the list a fold shrank", async () => {
		// Six turns, and a fold that left the live list holding only the last two messages: the
		// messages a fold replaced are gone from `get_messages` but still in the entry log.
		const entries: string[] = [];
		for (let turn = 0; turn < 6; turn += 1) {
			entries.push(messageLine("user", `q${turn}`, turn * 2 + 1));
			entries.push(messageLine("assistant", `a${turn}`, turn * 2 + 2));
		}
		const path = writeSessionFile(bench!, "folded.jsonl", bench!.project, entries);
		writeFileSync(join(bench!.agentDir, "folded"), "");
		const live = await bench!.pool.open(bench!.project, path);

		const payload = await api.bootstrap(contextOf(bench!), bench!.project, live.sessionFile);

		// Five whole turns numbered against every question the session asked — cut from the live
		// list this page began inside turn #5 and called it #1, so the numbers repeated.
		expect(payload.messages).toHaveLength(10);
		expect(payload.messages[0]).toMatchObject({ role: "user", content: "q1" });
		expect(payload.turnOffset).toBe(1);
		expect(payload.oldestOffset).toBe(2);
		expect(payload.hasMore).toBe(true);
	});

	it("keeps the session it painted last, over a newer one on disk", async () => {
		const older = writeSessionFile(bench!, "older.jsonl", bench!.project, [messageLine("user", "old", 1)]);
		writeSessionFile(bench!, "newer.jsonl", bench!.project, [messageLine("user", "new", 2)]);

		await api.bootstrap(contextOf(bench!), bench!.project, older);

		const stored = JSON.parse(readFileSync(join(bench!.root, "state.json"), "utf8"));
		expect(stored.lastSession[bench!.project]).toBe(older);
		expect((await api.bootstrap(contextOf(bench!), bench!.project)).state?.sessionFile).toBe(older);
	});

	it("keeps that choice across a bridge restart", async () => {
		const older = writeSessionFile(bench!, "older.jsonl", bench!.project, [messageLine("user", "old", 1)]);
		writeSessionFile(bench!, "newer.jsonl", bench!.project, [messageLine("user", "new", 2)]);
		const first = await api.bootstrap(contextOf(bench!), bench!.project, older);
		expect(first.state?.sessionFile).toBe(older);

		const restarted = new SessionPool({
			piBin: process.execPath,
			piArgs: [FAKE_PI],
			stateFile: join(bench!.root, "state.json"),
			agentDir: bench!.agentDir,
		});
		await restarted.init(bench!.project, "cwd");
		expect(restarted.lastSessionFor(bench!.project)).toBe(older);
		expect((await api.bootstrap(contextOf(bench!, restarted), bench!.project)).state?.sessionFile).toBe(older);
		await restarted.closeAll();
	});

	it("keeps a remembered project whose directory is not mounted right now", async () => {
		// The startup check is what decides a project is gone; an entry it left alone must
		// survive a reload, or an unmounted drive loses its place in the sidebar.
		const statePath = join(bench!.root, "state.json");
		const unreachable = join(bench!.root, "not-mounted", "project");
		writeFileSync(
			statePath,
			JSON.stringify({ workspaces: [bench!.project, unreachable], active: bench!.project }),
		);

		const pool = new SessionPool({
			piBin: process.execPath,
			piArgs: [FAKE_PI],
			stateFile: statePath,
			agentDir: bench!.agentDir,
		});
		const active = await pool.init(bench!.project, "stored");

		expect(active).toBe(bench!.project);
		// Still listed as a stopped workspace: the console can show it and say why it fails.
		const listed = pool.list().map((workspace) => [workspace.cwd, workspace.running]);
		expect(listed).toEqual([
			[bench!.project, false],
			[unreachable, false],
		]);
		// And the file is not rewritten on the way through.
		expect(JSON.parse(readFileSync(statePath, "utf8")).workspaces).toEqual([bench!.project, unreachable]);
		await pool.closeAll();
	});

	it("falls back to the newest session when the remembered file is gone", async () => {
		const older = writeSessionFile(bench!, "older.jsonl", bench!.project, [messageLine("user", "old", 1)]);
		const newer = writeSessionFile(bench!, "newer.jsonl", bench!.project, [messageLine("user", "new", 2)]);
		await api.bootstrap(contextOf(bench!), bench!.project, older);

		unlinkSync(older);

		const payload = await api.bootstrap(contextOf(bench!), bench!.project);
		expect(payload.state?.sessionFile).toBe(newer);
	});

	it("pages the newest turns and hands back the older ones", async () => {
		const entries = Array.from({ length: 35 }, (_, index) => messageLine("user", `m${index}`, index + 1));
		const path = writeSessionFile(bench!, "long.jsonl", bench!.project, entries);

		const payload = await api.bootstrap(contextOf(bench!), bench!.project, path);
		expect(payload.messages).toHaveLength(5);
		expect(payload.hasMore).toBe(true);
		expect(payload.oldestOffset).toBe(30);

		// The page before the painted one needs no process either: `before` is the offset above.
		const page = await api.messagePage(contextOf(bench!), {
			cwd: bench!.project,
			session: path,
			body: { before: String(payload.oldestOffset) },
		});
		expect(page.messages).toHaveLength(5);
		expect(page.hasMore).toBe(true);
		expect(page.oldestOffset).toBe(25);
		expect(identitySessions(bench!.agentDir)).toEqual([]);
	});
});

describe("deleting and stopping sessions", () => {
	it("stops a session that has a process but no file yet", async () => {
		const live = await bench!.pool.open(bench!.project);
		expect(existsSync(live.sessionFile)).toBe(false);

		const result = await api.deleteSession(contextOf(bench!), {
			cwd: bench!.project,
			body: { path: live.sessionFile },
		});

		expect(bench!.pool.get(live.sessionFile)).toBeUndefined();
		expect(result.projects).toEqual([]);
	});

	it("reports a session that has neither a process nor a file", async () => {
		const error = await failure(() =>
			api.deleteSession(contextOf(bench!), { cwd: bench!.project, body: { path: join(bench!.root, "ghost.jsonl") } }),
		);
		expect(error.status).toBe(404);
	});

	it("stops every process, repeatably, and reports the list afterwards", async () => {
		const { pool, project } = bench!;
		await pool.open(project);
		await pool.fresh(project);
		const context = contextOf(bench!);

		await api.stopAll(context, { cwd: project, body: {} });
		expect(pool.list().every((workspace) => !workspace.running)).toBe(true);

		const again = await api.stopAll(context, { cwd: project, body: {} });
		expect(again.workspaces.every((workspace) => !workspace.running)).toBe(true);
	});
});

describe("the state file's lastSession", () => {
	it("keeps only a workspace and a path that are strings", async () => {
		const path = join(bench!.root, "manual-state.json");
		writeFileSync(
			path,
			JSON.stringify({ workspaces: [], lastSession: { "/a": "/a/s1.jsonl", "/b": "", "/c": 5, "": "/d.jsonl" } }),
		);

		expect(await readState(path)).toEqual({ workspaces: [], lastSession: { "/a": "/a/s1.jsonl" } });
	});

	it("writes the session a directory was painted at back with the workspace list", async () => {
		const path = join(bench!.root, "written-state.json");
		await writeState(path, { workspaces: ["/a"], active: "/a", lastSession: { "/a": "/a/s1.jsonl" } });

		expect(JSON.parse(readFileSync(path, "utf8"))).toEqual({
			workspaces: ["/a"],
			active: "/a",
			lastSession: { "/a": "/a/s1.jsonl" },
		});
	});
});

describe("workspace registration and deletion", () => {
	it("registers a directory without starting a process", async () => {
		const result = await api.registerWorkspace(contextOf(bench!), {
			cwd: bench!.project,
			body: { path: bench!.project },
		});

		expect(result.workspaces).toEqual([
			{ cwd: bench!.project, name: "project", busy: false, running: false, sessions: [] },
		]);
		expect(identitySessions(bench!.agentDir)).toEqual([]);
	});

	it("reports a directory that does not exist", async () => {
		const error = await failure(() =>
			api.registerWorkspace(contextOf(bench!), { cwd: bench!.project, body: { path: join(bench!.root, "missing") } }),
		);
		expect(error.status).toBe(404);
	});

	it("deletes a project's session files, its processes and its remembered entry", async () => {
		const live = await bench!.pool.open(bench!.project);
		const path = writeSessionFile(bench!, "s1.jsonl", bench!.project, [messageLine("user", "one", 1)]);
		await api.bootstrap(contextOf(bench!), bench!.project, path);

		const result = await api.deleteWorkspace(contextOf(bench!), {
			cwd: bench!.project,
			body: { path: bench!.project, confirm: true },
		});

		expect(bench!.pool.get(live.sessionFile)).toBeUndefined();
		expect(existsSync(path)).toBe(false);
		expect(result.projects).toEqual([]);
		expect(result.workspaces.some((workspace) => workspace.cwd === bench!.project)).toBe(false);
		const stored = JSON.parse(readFileSync(join(bench!.root, "state.json"), "utf8"));
		expect(stored.lastSession?.[bench!.project]).toBeUndefined();
	});
});

describe("forking a session", () => {
	/** Two turns, so a fork can drop exactly one of them. */
	function twoTurns(): string {
		return writeSessionFile(bench!, "s1.jsonl", bench!.project, [
			messageLine("user", "first question", 1),
			messageLine("assistant", "first answer", 2),
			messageLine("user", "second question", 3),
			messageLine("assistant", "second answer", 4),
		]);
	}

	it("copies the history before the dropped turn and starts a process on the copy", async () => {
		const source = twoTurns();

		const payload = await api.forkSession(contextOf(bench!), {
			cwd: bench!.project,
			body: { dropTurns: 1 },
			session: source,
		});

		const forkedPath = payload.state?.sessionFile;
		expect(forkedPath).toBeDefined();
		expect(forkedPath).not.toBe(source);
		// The copy is a conversation pi can continue, not a text file to read.
		expect(payload.process).toBe("running");
		expect(bench!.pool.get(forkedPath!)).toBeDefined();
		// What was copied is on disk: the fake pi reports no history of its own.
		const copied = readFileSync(forkedPath!, "utf8")
			.trim()
			.split("\n")
			.map((line) => JSON.parse(line) as { type: string; message?: { content: string } })
			.filter((entry) => entry.type === "message")
			.map((entry) => entry.message?.content);
		expect(copied).toEqual(["first question", "first answer"]);
		// The original keeps every turn: forking removes nothing from the conversation it came from.
		expect(readFileSync(source, "utf8").split("\n").filter((line) => line.includes('"message"'))).toHaveLength(4);
	});

	it("marks the conversation it came from instead of changing it", async () => {
		const source = twoTurns();

		await api.forkSession(contextOf(bench!), { cwd: bench!.project, body: { dropTurns: 1 }, session: source });

		const lines = readFileSync(source, "utf8").trim().split("\n").map((line) => JSON.parse(line));
		const last = lines.at(-1) as { type: string; name?: string };
		expect(last).toMatchObject({ type: "session_info", name: "first question (已分叉)" });
	});

	it("does not mark it twice when the same turn is forked again", async () => {
		const source = twoTurns();

		await api.forkSession(contextOf(bench!), { cwd: bench!.project, body: { dropTurns: 1 }, session: source });
		await api.forkSession(contextOf(bench!), { cwd: bench!.project, body: { dropTurns: 1 }, session: source });

		const names = readFileSync(source, "utf8").split("\n").filter((line) => line.includes("已分叉"));
		expect(names).toHaveLength(1);
	});

	it("refuses a request that names no session", async () => {
		const caught = await failure(() => api.forkSession(contextOf(bench!), { cwd: bench!.project, body: {} }));
		expect(caught.status).toBe(400);
	});
});

describe("idle reaping", () => {
	it("schedules no sweep at all when the idle budget is zero or negative", async () => {
		const sweep = vi.spyOn(globalThis, "setInterval");
		const options = {
			piBin: process.execPath,
			piArgs: [FAKE_PI],
			stateFile: join(bench!.root, "state-idle.json"),
			agentDir: bench!.agentDir,
		};
		const off = new SessionPool({ ...options, idleTimeoutMs: 0 });
		const never = new SessionPool({ ...options, idleTimeoutMs: -1 });

		expect(sweep).not.toHaveBeenCalled();
		sweep.mockRestore();
		await off.closeAll();
		await never.closeAll();
	});
});

describe("repainting a session that is mid-turn", () => {
	type Written = { messages: { role: string; content: { type: string; text?: string }[] | string }[] };
	const textOf = (payload: Written): string =>
		payload.messages
			.filter((message) => message.role === "assistant")
			.map((message) => (typeof message.content === "string" ? message.content : message.content.map((block) => block.text ?? "").join("")))
			.join("");

	/**
	 * The bug this pins: the console has one conversation on screen and switches to another,
	 * then back. Nothing about the first session stopped — the bridge reuses its process and
	 * never sends an abort — but the repaint used to look like a restart.
	 *
	 * The disk is the archive; a running process is the truth. Its `get_messages` holds the
	 * assistant message being written, which the file does not have until `message_end`, so a
	 * repaint that reads the process shows everything that arrived while the console was away.
	 */
	it("keeps what the run produced while the console was looking elsewhere", async () => {
		const { pool, project } = bench!;
		// A slow fixture: opening the other session spawns a node process, which costs more
		// than the 200ms the default run takes, and the test needs the run to still be going.
		process.env.FAKE_PI_TICK_MS = "150";
		const a = await pool.open(project);

		await a.pi.send({ type: "prompt", message: "开始" });
		const live = async (): Promise<string> => textOf(await a.pi.send<Written>({ type: "get_messages" }));
		await vi.waitFor(async () => expect((await live()).length).toBeGreaterThan(0), { timeout: 15_000 });
		const onLeaving = await live();

		// Another conversation is opened and read: the first one keeps producing, so wait for
		// it to have produced something rather than for a duration on a shared runner.
		await pool.fresh(project);
		await vi.waitFor(async () => expect((await live()).length).toBeGreaterThan(onLeaving.length), { timeout: 15_000 });

		const payload = await api.bootstrap(contextOf(bench!), project, a.sessionFile);
		delete process.env.FAKE_PI_TICK_MS;
		expect(payload.process).toBe("running");
		expect(payload.state?.isStreaming).toBe(true);
		// What arrived while the console was away is in the repaint: the process, not the file.
		expect(textOf(payload as unknown as Written).length).toBeGreaterThan(onLeaving.length);
		expect(payload.messages.at(-1)?.role).toBe("assistant");
	});

	it("paints that repaint as a turn still being written, not as one about to start", async () => {
		const { pool, project } = bench!;
		const entry = await pool.open(project);
		await entry.pi.send({ type: "prompt", message: "开始" });
		// The repaint has to catch the run mid-flight, so wait until a fragment exists: it is
		// still streaming then, and no duration has to be guessed.
		await vi.waitFor(
			async () => {
				expect(textOf(await entry.pi.send<Written>({ type: "get_messages" })).length).toBeGreaterThan(0);
			},
			{ timeout: 15_000 },
		);

		const payload = await api.bootstrap(contextOf(bench!), project, entry.sessionFile);
		const state = consoleReducer(initialState, { type: "set_session", payload });

		expect(state.running).toBe(true);
		expect(state.turns.at(-1)?.status).toBe("streaming");
		expect(state.activeTurnId).toBe(state.turns.at(-1)?.id);
		// No second ring and no "正在准备这一轮…": the turn on screen is the one being written.
		expect(awaitingNextTurn({ pending: state.pending, running: state.running, activeTurnId: state.activeTurnId })).toBe(false);
	});

	it("closes the turn once the run settles and the session is repainted", async () => {
		const { pool, project } = bench!;
		const entry = await pool.open(project);
		await entry.pi.send({ type: "prompt", message: "开始" });
		// Five ticks of 40ms plus the settle frame: waiting for the run to settle is the
		// assertion, waiting 400ms was a guess that a loaded runner breaks.
		await vi.waitFor(
			async () => {
				const settling = await api.bootstrap(contextOf(bench!), project, entry.sessionFile);
				expect(settling.state?.isStreaming).toBe(false);
			},
			{ timeout: 15_000, interval: 50 },
		);

		const payload = await api.bootstrap(contextOf(bench!), project, entry.sessionFile);
		const state = consoleReducer(initialState, { type: "set_session", payload });

		expect(payload.state?.isStreaming).toBe(false);
		expect(state.running).toBe(false);
		expect(state.turns.every((turn) => turn.status === "done")).toBe(true);
		expect(state.activeTurnId).toBeNull();
	});
});
