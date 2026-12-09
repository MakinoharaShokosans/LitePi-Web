/**
 * The JSONL RPC transport to a `pi --mode rpc` child.
 *
 * Everything above this file talks to pi through `send`/`write`, so the framing rules here are
 * the rules of the whole bridge: one line out is one command, one line in is either the answer
 * to that command or a session event, and a child that dies has to reject whatever was waiting
 * instead of leaving a request hanging for two minutes.
 *
 * The child is faked at `spawn` so a line can be delivered in pieces, out of order, twice, or
 * not at all — none of which a real pi would do on request.
 */

import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const spawnMock = vi.hoisted(() => vi.fn());

vi.mock("node:child_process", () => ({ spawn: spawnMock }));

const { PiProcess } = await import("../../server/runtime/pi-process.ts");

class FakeChild extends EventEmitter {
	readonly stdout = new PassThrough();
	readonly stderr = new PassThrough();
	readonly stdin = new PassThrough();
	readonly written: string[] = [];
	readonly kill = vi.fn((signal: string) => {
		this.signals.push(signal);
		// A real child exits on its own schedule, so the caller has time to attach its listener.
		if (signal === "SIGTERM") queueMicrotask(() => this.exit(0, "SIGTERM"));
		return true;
	});
	readonly signals: string[] = [];
	exitCode: number | null = null;

	constructor() {
		super();
		this.stdin.on("data", (chunk: Buffer) => this.written.push(chunk.toString("utf8")));
	}

	/** Answers a command by id, the way pi does. */
	respond(response: Record<string, unknown>): void {
		this.stdout.write(`${JSON.stringify({ type: "response", ...response })}\n`);
	}

	emitEvent(event: Record<string, unknown>): void {
		this.stdout.write(`${JSON.stringify(event)}\n`);
	}

	exit(code: number | null, signal: string | null = null): void {
		this.exitCode = code;
		this.emit("exit", code, signal);
	}
}

let child: FakeChild;

function make(): InstanceType<typeof PiProcess> {
	return new PiProcess({ bin: "pi", args: [], cwd: "/work" });
}

/** Spawns the child and lets the 150 ms startup grace elapse. */
async function started(process: InstanceType<typeof PiProcess>): Promise<void> {
	const starting = process.ensureStarted();
	await vi.advanceTimersByTimeAsync(200);
	await starting;
}

const commands = (): Array<Record<string, unknown>> =>
	child.written.join("").split("\n").filter((line) => line.trim().length > 0).map((line) => JSON.parse(line));

beforeEach(() => {
	vi.useFakeTimers();
	child = new FakeChild();
	spawnMock.mockReset();
	spawnMock.mockReturnValue(child);
	// stderr writes from the transport itself are noise in a test run.
	vi.spyOn(process.stderr, "write").mockReturnValue(true);
});

afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
});

describe("starting", () => {
	it("spawns pi once, in rpc mode, in the project directory", async () => {
		const process_ = make();
		await started(process_);
		await process_.ensureStarted();

		expect(spawnMock).toHaveBeenCalledTimes(1);
		expect(spawnMock.mock.calls[0]?.[0]).toBe("pi");
		expect(spawnMock.mock.calls[0]?.[1]).toEqual(["--mode", "rpc"]);
		expect((spawnMock.mock.calls[0]?.[2] as { cwd: string }).cwd).toBe("/work");
	});

	it("rejects when the child dies during the startup grace", async () => {
		const process_ = make();
		const starting = process_.ensureStarted();
		await vi.advanceTimersByTimeAsync(10);
		child.exit(1);

		// A pi that dies on the first line is a broken install, not a session that will retry.
		await expect(starting).rejects.toThrow("pi exited during startup");
	});

	it("starts again after a stop", async () => {
		const process_ = make();
		await started(process_);
		await process_.stop();
		spawnMock.mockReturnValue(child = new FakeChild());
		await started(process_);

		expect(spawnMock).toHaveBeenCalledTimes(2);
	});
});

describe("one command, one answer", () => {
	it("writes a single JSON line carrying an id", async () => {
		const process_ = make();
		const answer = process_.send({ type: "get_state" });
		await vi.advanceTimersByTimeAsync(200);

		const line = commands()[0];
		expect(line?.["type"]).toBe("get_state");
		expect(String(line?.["id"])).toMatch(/^web_\d+$/);

		child.respond({ id: line?.["id"], success: true, data: { sessionId: "s1" } });
		await expect(answer).resolves.toEqual({ sessionId: "s1" });
	});

	it("keeps two answers apart when they come back out of order", async () => {
		const process_ = make();
		await started(process_);
		const first = process_.send({ type: "get_state" });
		const second = process_.send({ type: "get_messages" });
		await vi.advanceTimersByTimeAsync(10);
		const idOf = (type: string): unknown => commands().find((line) => line["type"] === type)?.["id"];

		child.respond({ id: idOf("get_messages"), success: true, data: "second" });
		child.respond({ id: idOf("get_state"), success: true, data: "first" });

		// The correlation is by id, not by arrival: a slow answer must not be given to the
		// caller that asked last.
		await expect(first).resolves.toBe("first");
		await expect(second).resolves.toBe("second");
	});

	it("rejects with pi's own message when the command failed", async () => {
		const process_ = make();
		const answer = process_.send({ type: "set_model", provider: "x", id: "y" });
		await vi.advanceTimersByTimeAsync(200);
		child.respond({ id: commands()[0]?.["id"], success: false, error: "unknown model: y" });

		await expect(answer).rejects.toThrow("unknown model: y");
	});

	it("falls back to a plain refusal when pi gives no reason", async () => {
		const process_ = make();
		const answer = process_.send({ type: "get_state" });
		await vi.advanceTimersByTimeAsync(200);
		child.respond({ id: commands()[0]?.["id"], success: false });

		await expect(answer).rejects.toThrow("pi rejected the command");
	});

	it("does not wait for an answer to a write", async () => {
		const process_ = make();
		await started(process_);
		await process_.write({ type: "extension_ui_response", id: "e1", value: true });

		// Extension answers have no `response` line, so waiting for one would hang the turn.
		expect(commands().at(-1)).toEqual({ type: "extension_ui_response", id: "e1", value: true });
	});
});

describe("lines on stdout", () => {
	it("forwards an event to every subscriber", async () => {
		const process_ = make();
		await started(process_);
		const seen: string[] = [];
		process_.onEvent((event) => seen.push(event.type));
		child.emitEvent({ type: "agent_start" });

		await vi.advanceTimersByTimeAsync(10);
		expect(seen).toEqual(["agent_start"]);
	});

	it("stops forwarding once unsubscribed", async () => {
		const process_ = make();
		await started(process_);
		const seen: string[] = [];
		const off = process_.onEvent((event) => seen.push(event.type));
		off();
		child.emitEvent({ type: "agent_start" });

		await vi.advanceTimersByTimeAsync(10);
		expect(seen).toEqual([]);
	});

	it("ignores a line that is not JSON, and reads the next one", async () => {
		const process_ = make();
		await started(process_);
		const seen: string[] = [];
		process_.onEvent((event) => seen.push(event.type));

		// An extension printing to stdout is not a protocol message.
		child.stdout.write("console.log from an extension\n");
		child.emitEvent({ type: "agent_start" });

		await vi.advanceTimersByTimeAsync(10);
		expect(seen).toEqual(["agent_start"]);
	});

	it("reads a line that arrived in two chunks", async () => {
		const process_ = make();
		await started(process_);
		const seen: string[] = [];
		process_.onEvent((event) => seen.push(event.type));

		child.stdout.write('{"type":"agent_');
		child.stdout.write('start"}\n');

		await vi.advanceTimersByTimeAsync(10);
		expect(seen).toEqual(["agent_start"]);
	});

	it("ignores a response nobody is waiting for", async () => {
		const process_ = make();
		await started(process_);
		const seen: string[] = [];
		process_.onEvent((event) => seen.push(event.type));

		child.respond({ id: "web_999", success: true, data: null });

		// A late answer to a timed-out request is not an event, and not a crash.
		await vi.advanceTimersByTimeAsync(10);
		expect(seen).toEqual([]);
	});
});

describe("a child that goes away", () => {
	it("rejects everything that was waiting, with pi's own stderr", async () => {
		const process_ = make();
		const answer = process_.send({ type: "get_state" });
		await vi.advanceTimersByTimeAsync(200);
		child.stderr.write("Error: no credentials\n");
		child.exit(1);

		await expect(answer).rejects.toThrow("no credentials");
	});

	it("tells the exit listeners", async () => {
		const process_ = make();
		await started(process_);
		const exits = vi.fn();
		process_.onExit(exits);
		child.exit(0, "SIGTERM");

		// A stop the bridge asked for is not reported as a crash, but it is still an exit.
		expect(exits).toHaveBeenCalledTimes(1);
	});

	it("refuses to write into a pipe that was closed under it", async () => {
		const process_ = make();
		await started(process_);
		child.stdin.destroy();

		// The child is still there, so this is the write path's own refusal rather than a
		// respawn: nothing is sent, and the turn hears about it instead of hanging.
		await expect(process_.write({ type: "get_state" })).rejects.toThrow("not writable");
		await expect(process_.send({ type: "get_state" })).rejects.toThrow("not writable");
	});
});

describe("stopping", () => {
	it("asks with SIGTERM and waits for the exit", async () => {
		const process_ = make();
		await started(process_);
		await process_.stop();

		expect(child.signals).toEqual(["SIGTERM"]);
	});

	it("insists with SIGKILL when the child does not leave", async () => {
		const process_ = make();
		await started(process_);
		child.kill.mockImplementation((signal: string) => {
			child.signals.push(signal);
			return true;
		});

		const stopping = process_.stop();
		await vi.advanceTimersByTimeAsync(1600);
		await stopping;

		// A pi that ignores SIGTERM would otherwise keep the port and the file open forever.
		expect(child.signals).toEqual(["SIGTERM", "SIGKILL"]);
	});

	it("does nothing when no child was ever started", async () => {
		const process_ = make();
		await process_.stop();

		expect(child.signals).toEqual([]);
	});
});

describe("the response ceiling", () => {
	it("gives up after two minutes and says which command", async () => {
		const process_ = make();
		const answer = process_.send({ type: "get_state" });
		// The expectation is attached before the clock moves, so the rejection is never loose.
		const refusal = expect(answer).rejects.toThrow('timed out waiting for "get_state"');
		await vi.advanceTimersByTimeAsync(121_000);

		await refusal;
	});
});
