/**
 * Choosing a transport: the local bridge when it answers, the demo when it does not.
 *
 * Every rule here was a bug once: a single refused probe painted the demo transcript over a
 * bridge that was two seconds from listening, a 401 hid the login page behind a convincing
 * scripted conversation, and a tab that had already talked to a real bridge fell back to the
 * demo mid-session. The console only ever gets one of them per page load.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAdaptiveClient } from "../../web/src/api/transport/adaptive-client.ts";
import type { ConsoleApi } from "../../web/src/api/client.ts";
import { UnauthorizedError } from "../../web/src/api/errors.ts";

type Stub = { api: ConsoleApi; calls: Record<string, ReturnType<typeof vi.fn>> };

/** A transport whose members are all spies, so the test can see which one was called. */
function stub(mode: "bridge" | "demo"): Stub {
	const calls: Record<string, ReturnType<typeof vi.fn>> = {};
	const defaults: Record<string, () => unknown> = {
		subscribe: () => () => undefined,
		auth: () => ({ required: false, authenticated: true }),
	};
	const api = new Proxy(
		{ mode },
		{
			get(_target, property: string) {
				if (property === "mode") return mode;
				// A transport must not look like a thenable, or `await transport` would call it.
				if (property === "then") return undefined;
				calls[property] ??= vi.fn(defaults[property] ?? (async () => []));
				return calls[property];
			},
		},
	) as unknown as ConsoleApi;
	return { api, calls };
}

const PROBE_MS = 300;

let bridge: Stub;
let demo: Stub;

/** The spy for one member, created on first use so it can be armed before it is called. */
function arm(stub_: Stub, name: string): ReturnType<typeof vi.fn> {
	void (stub_.api as unknown as Record<string, unknown>)[name];
	const spy = stub_.calls[name];
	if (spy === undefined) throw new Error(`no spy for ${name}`);
	return spy;
}

function make(options: { demoOnly?: boolean; probeGraceMs?: number } = {}): ReturnType<typeof createAdaptiveClient> {
	return createAdaptiveClient(bridge.api, demo.api, options);
}

beforeEach(() => {
	vi.useFakeTimers();
	bridge = stub("bridge");
	demo = stub("demo");
});

afterEach(() => {
	vi.useRealTimers();
});

describe("the demo build", () => {
	it("never probes a bridge it does not have", async () => {
		const client = make({ demoOnly: true });
		await client.auth();
		await client.bootstrap();

		// A public demo that probed first would leave a 404 behind every visit.
		expect(bridge.calls["workspaces"]).toBeUndefined();
		expect(bridge.calls["auth"]).toBeUndefined();
		expect(demo.calls["bootstrap"]).toHaveBeenCalled();
		expect(client.mode).toBe("demo");
	});
});

describe("a bridge that answers", () => {
	it("is the transport for the rest of the tab", async () => {
		const client = make();
		await client.bootstrap();

		expect(bridge.calls["bootstrap"]).toHaveBeenCalledTimes(1);
		expect(demo.calls["bootstrap"]).toBeUndefined();
		expect(client.mode).toBe("bridge");
	});

	it("is not re-probed on every call", async () => {
		const client = make();
		await client.bootstrap();
		await client.bootstrap();
		await client.files();

		expect(bridge.calls["workspaces"]).toHaveBeenCalledTimes(1);
	});

	it("is not replaced by the demo when it stops answering", async () => {
		const client = make();
		await client.bootstrap();
		// A reset is the only way back to the probe: a chosen transport is never re-resolved.
		client.reset();
		arm(bridge, "workspaces").mockRejectedValue(new Error("ECONNREFUSED"));

		// Mixing real turns with scripted ones is worse than a visible link error.
		await expect(client.files()).rejects.toThrow("ECONNREFUSED");
		expect(demo.calls["files"]).toBeUndefined();
		expect(client.mode).toBe("bridge");
	});
});

describe("a bridge that wants a password", () => {
	it("is chosen, and the refusal is handed on", async () => {
		const client = make();
		arm(bridge, "workspaces").mockRejectedValue(new UnauthorizedError());

		// Falling back to the demo would hide the login page behind a scripted transcript.
		await expect(client.bootstrap()).rejects.toBeInstanceOf(UnauthorizedError);
		expect(demo.calls["bootstrap"]).toBeUndefined();
	});

	it("stays chosen after auth, even if the probe is run again", async () => {
		const client = make();
		await client.auth();
		client.reset();
		arm(bridge, "workspaces").mockRejectedValue(new Error("ECONNREFUSED"));

		await expect(client.bootstrap()).rejects.toThrow("ECONNREFUSED");
		expect(demo.calls["bootstrap"]).toBeUndefined();
	});
});

describe("a bridge that is a moment away", () => {
	it("is waited for inside the startup grace", async () => {
		const client = make({ probeGraceMs: 1000 });
		arm(bridge, "workspaces").mockRejectedValueOnce(new Error("ECONNREFUSED"));
		arm(bridge, "workspaces").mockRejectedValueOnce(new Error("ECONNREFUSED"));
		const answer = client.bootstrap();

		await vi.advanceTimersByTimeAsync(PROBE_MS * 2);
		await answer;

		// A tab opened by the launcher can land before the server listens.
		expect(bridge.calls["bootstrap"]).toHaveBeenCalled();
		expect(demo.calls["bootstrap"]).toBeUndefined();
	});

	it("is given up on after the grace, and the demo takes over", async () => {
		const client = make({ probeGraceMs: 600 });
		arm(bridge, "workspaces").mockRejectedValue(new Error("ECONNREFUSED"));
		const answer = client.bootstrap();

		await vi.advanceTimersByTimeAsync(1000);
		await answer;

		expect(demo.calls["bootstrap"]).toHaveBeenCalledTimes(1);
		expect(client.mode).toBe("demo");
	});
});

describe("the workspace and the session", () => {
	it("are given to the bridge even when the demo is what answers", async () => {
		const client = make({ demoOnly: true });
		client.setWorkspace("/work");
		client.setSession("/work/s.jsonl");
		await client.bootstrap();

		// The bridge keeps them so that a tab which finds one later still targets the right
		// project and conversation.
		expect(bridge.calls["setWorkspace"]).toHaveBeenCalledWith("/work");
		expect(bridge.calls["setSession"]).toHaveBeenCalledWith("/work/s.jsonl");
	});
});

describe("the demo transport", () => {
	it("is loaded once, even by two calls that start together", async () => {
		const factory = vi.fn(async () => demo.api);
		const client = createAdaptiveClient(bridge.api, factory, { demoOnly: true });
		await Promise.all([client.bootstrap(), client.files()]);

		// Two imports of the demo chunk would build two scripted sessions.
		expect(factory).toHaveBeenCalledTimes(1);
	});

	it("survives a reset, so its scripted session is not rebuilt", async () => {
		const factory = vi.fn(async () => demo.api);
		const client = createAdaptiveClient(bridge.api, factory, { demoOnly: true });
		await client.bootstrap();
		client.reset();
		await client.bootstrap();

		expect(factory).toHaveBeenCalledTimes(1);
	});

	it("is looked for again after a reset", async () => {
		const client = make();
		await client.bootstrap();
		client.reset();
		await client.bootstrap();

		expect(bridge.calls["workspaces"]).toHaveBeenCalledTimes(2);
	});
});

describe("subscribing before the transport is chosen", () => {
	it("holds the callbacks until one is", async () => {
		const client = make();
		const onEvent = vi.fn();
		const onLink = vi.fn();
		const stop = client.subscribe(onEvent, onLink);
		await vi.advanceTimersByTimeAsync(0);

		expect(bridge.calls["subscribe"]).toHaveBeenCalledWith(onEvent, onLink);

		stop();
	});

	it("never subscribes when it was already dropped", async () => {
		const client = make();
		client.subscribe(vi.fn(), vi.fn())();
		await vi.advanceTimersByTimeAsync(0);

		// Opening the bridge's EventSource first is what told a tab that had not decided yet
		// that its link was down.
		expect(bridge.calls["subscribe"]).toBeUndefined();
	});
});

describe("the mode it reports", () => {
	it("is the bridge before anything has been chosen", () => {
		const client = make();

		// A demo ribbon must not flash over a console that is about to connect.
		expect(client.mode).toBe("bridge");
	});
});
