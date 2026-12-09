/**
 * @vitest-environment jsdom
 *
 * The demo transport: the thing a reader who opens the Pages build meets instead of a bridge.
 *
 * Nothing here is a stand-in for the real bridge — it *is* the product on that URL, so the
 * questions are the ones a visitor asks: does it open without a password, does a prompt stream
 * an answer, does the stop button stop it, does a switch survive a reload, and does the demo say
 * honestly what it cannot do.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MockClient } from "../../web/src/api/mock-transport.ts";
import type { PiEvent } from "../../web/src/api/types.ts";

let client: MockClient;
let frames: PiEvent[];

function collect(): void {
	frames = [];
	client.subscribe((event) => frames.push(event));
}

/** Runs every timer the scripted turn scheduled. */
function play(ms = 60_000): void {
	vi.advanceTimersByTime(ms);
}

const types = (): string[] => frames.map((frame) => frame.type);

beforeEach(() => {
	vi.useFakeTimers();
	client = new MockClient();
	collect();
});

afterEach(() => {
	vi.useRealTimers();
});

describe("opening the demo", () => {
	it("never asks for a password", async () => {
		// There is no bridge to protect, and a login page on a public demo is a wall.
		await expect(client.auth()).resolves.toEqual({ required: false, authenticated: true });
	});

	it("paints a conversation worth reading", async () => {
		const payload = await client.bootstrap();

		expect(payload.messages.length).toBeGreaterThan(0);
		expect(payload.models.length).toBeGreaterThan(0);
		expect(payload.commands.length).toBeGreaterThan(0);
		expect(payload.process).toBe("running");
		expect(payload.state?.isStreaming).toBe(false);
	});

	it("reports its link as up on subscribe, so nothing waits to reconnect", () => {
		const link = vi.fn();
		client.subscribe(() => undefined, link);

		// A demo that showed `重连中` on arrival would look broken to every visitor.
		expect(link).toHaveBeenCalledWith(true);
	});
});

describe("a prompt", () => {
	it("streams an answer and settles", async () => {
		await client.prompt("你好");

		expect(types().slice(0, 4)).toEqual([
			"agent_start",
			"message_start",
			"message_end",
			"message_start",
		]);
		expect((await client.liveState()).state?.isStreaming).toBe(true);

		play();

		expect(types()).toContain("message_update");
		expect(types()).toContain("tool_execution_end");
		expect(types().at(-1)).toBe("agent_settled");
		expect((await client.liveState()).state?.isStreaming).toBe(false);
	});

	it("adds the question and the answer to the transcript", async () => {
		const before = (await client.bootstrap()).messages.length;
		await client.prompt("数一数文件");
		play();

		const after = (await client.bootstrap()).messages;
		expect(after.length).toBeGreaterThan(before + 1);
		expect(after.some((message) => message.role === "user" && message.content === "数一数文件")).toBe(true);
		expect(after.at(-1)?.role).toBe("assistant");
	});

	it("stops the previous answer when a second prompt arrives", async () => {
		await client.prompt("第一问");
		// Far enough in that the first turn has its tool call scheduled and one delta drawn.
		play(300);
		const seen = frames.length;

		await client.prompt("第二问");
		play();

		// One turn at a time: the second prompt ends the first, so the first turn's tool call
		// never arrives. Two of them would mean the old answer kept writing under the new one.
		expect(frames.slice(seen)[0]?.type).toBe("agent_start");
		expect(frames.filter((frame) => frame.type === "tool_execution_end")).toHaveLength(1);
	});
});

describe("the stop button", () => {
	it("closes the turn and sends nothing more", async () => {
		await client.prompt("慢慢来");
		play(300);
		await client.abort();
		const afterAbort = frames.length;

		play();

		expect(frames.at(-1)).toEqual({ type: "agent_settled", aborted: true });
		// The scripted turn keeps its own timers: a stop that only flips a flag would let the
		// answer carry on writing into a turn the reader already closed.
		expect(frames.length).toBe(afterAbort);
		expect((await client.liveState()).state?.isStreaming).toBe(false);
	});

	it("leaves the console idle after a stop", async () => {
		await client.prompt("第一问");
		await client.abort();
		await client.prompt("第二问");
		play();

		// The second prompt still runs: a stop is not a broken demo.
		expect(types().at(-1)).toBe("agent_settled");
	});
});

describe("the switches", () => {
	it("remembers a model, a thinking level and the two auto switches", async () => {
		const model = (await client.bootstrap()).models[1];
		await client.setModel(model.provider, model.id);
		await client.setThinking("high");
		await client.setAutoCompaction(false);
		await client.setAutoRetry(false);

		const state = (await client.bootstrap()).state;
		expect(state?.model?.id).toBe(model.id);
		expect(state?.thinkingLevel).toBe("high");
		expect(state?.autoCompactionEnabled).toBe(false);
		expect(state?.autoRetryEnabled).toBe(false);
	});

	it("keeps the two queue modes apart", async () => {
		await client.setSteeringMode("all");
		await client.setFollowUpMode("one-at-a-time");

		const state = (await client.bootstrap()).state;
		expect(state?.steeringMode).toBe("all");
		expect(state?.followUpMode).toBe("one-at-a-time");
	});
});

describe("sessions", () => {
	it("empties the transcript for a new session", async () => {
		await client.newSession();

		const payload = await client.bootstrap();
		expect(payload.messages).toEqual([]);
		expect(payload.state?.isStreaming).toBe(false);
	});

	it("stops the answer on screen when another session is picked", async () => {
		await client.prompt("还在跑");
		const paths = (await client.sessions())[0]?.sessions ?? [];
		const other = paths.find((entry) => entry.path.includes("77ab90cd")) ?? paths[0];

		client.setSession(other?.path ?? null);
		const seen = frames.length;
		play();

		// The demo keeps one transcript, so a switch can only re-label it — but the answer on
		// screen must stop, or it would write into a conversation it no longer belongs to.
		expect(frames.length).toBe(seen);
		expect((await client.bootstrap()).state?.sessionName).toBe("thinking 级别持久化");
	});

	it("says so honestly when asked to fork", async () => {
		await expect(client.forkSession(1)).rejects.toThrow("演示模式不能分叉会话");
	});

	it("drops a workspace's projects when it is deleted", async () => {
		const before = await client.bootstrap();
		const target = before.project?.cwd ?? "";
		const { projects } = await client.deleteWorkspace(target);

		expect(projects.some((project) => project.cwd === target)).toBe(false);
	});
});

describe("the stopped branch", () => {
	it("reports the process as stopped after stopAll", async () => {
		await client.prompt("停之前");
		await client.stopAll();

		// Hardcoding `running` here hid the whole stopped state of the console.
		expect((await client.bootstrap()).process).toBe("stopped");
	});

	it("comes back when a session is opened again", async () => {
		await client.stopAll();
		await client.openSession("/demo", "/demo/s.jsonl");

		expect((await client.bootstrap()).process).toBe("running");
	});
});
