/**
 * The adaptive client: it picks a transport once, forwards every console member to it
 * with the transport as receiver, and re-probes after `reset()`.
 */

import { describe, expect, it } from "vitest";
import { type ConsoleApi, type ConsoleTransport, createAdaptiveClient } from "../web/src/api/client.ts";

/** A transport stand-in: records every member it is asked for, as a terminal would. */
interface FakeTransport extends ConsoleApi {
	readonly calls: string[];
	/** Set when a call arrived with the wrong receiver. */
	wrongReceivers: string[];
}

/**
 * Builds a transport that answers everything. With `failing`, `workspaces()` rejects,
 * which is how an absent bridge looks to the probe.
 */
function fakeTransport(failing = false): FakeTransport {
	const calls: string[] = [];
	const wrongReceivers: string[] = [];
	const body: Record<string, unknown> = {
		calls,
		wrongReceivers,
		get mode(): "bridge" | "demo" {
			return "bridge";
		},
	};

	const fake = new Proxy(body, {
		get(target, property, receiver) {
			const own = Reflect.get(target, property, receiver) as unknown;
			if (own !== undefined) return own;
			const member = String(property);
			// The client returns the transport from an async function, so it must not look
			// like a thenable; only real members get a stand-in.
			if (member === "then") return undefined;
			return function (this: unknown, ...args: unknown[]): Promise<unknown> {
				if (this !== fake) wrongReceivers.push(member);
				calls.push(args.length > 0 ? `${member}(${args.length})` : member);
				if (failing && member === "workspaces") return Promise.reject(new Error("bridge is down"));
				return Promise.resolve(undefined);
			};
		},
	});

	return fake as unknown as FakeTransport;
}

/** The members the client answers with its own code, which are tested one by one. */
const OWN_MEMBERS = new Set(["mode", "reset", "setWorkspace", "setSession", "subscribe", "auth", "login", "logout"]);

/** Every member the client forwards, read off the client so a new one cannot be missed. */
function forwardedMembers(client: ConsoleTransport): string[] {
	return Object.keys(client).filter((member) => !OWN_MEMBERS.has(member));
}

describe("picking a transport", () => {
	it("probes the bridge once and then forwards to it", async () => {
		const bridge = fakeTransport();
		const client = createAdaptiveClient(bridge, fakeTransport());

		await client.bootstrap();

		expect(bridge.calls).toEqual(["workspaces", "bootstrap"]);
		expect(client.mode).toBe("bridge");
	});

	it("falls back to the demo transport when the bridge does not answer", async () => {
		const bridge = fakeTransport(true);
		const demo = fakeTransport();
		const client = createAdaptiveClient(bridge, demo, { probeGraceMs: 0 });

		await client.bootstrap();

		expect(bridge.calls).toEqual(["workspaces"]);
		expect(demo.calls).toEqual(["bootstrap"]);
		expect(client.mode).toBe("demo");
	});

	it("keeps looking for a bridge that is still starting", async () => {
		// The launcher opens the tab and starts the server at the same time: the first probe
		// fails on a console that was always going to connect, and one refusal used to paint
		// the demo transcript over a bridge that answered 400ms later.
		let attempts = 0;
		const bridge = fakeTransport();
		const down = new Proxy(bridge, {
			get(target, property, receiver) {
				if (property !== "workspaces") return Reflect.get(target, property, receiver) as unknown;
				return async () => {
					attempts += 1;
					if (attempts < 3) throw new Error("bridge is starting");
					return undefined;
				};
			},
		});
		const demo = fakeTransport();
		const client = createAdaptiveClient(down as ConsoleApi, demo, { probeGraceMs: 5_000 });

		await client.bootstrap();

		expect(attempts).toBe(3);
		expect(client.mode).toBe("bridge");
		expect(demo.calls).toEqual([]);
	});

	it("keeps the choice for later calls and re-probes only after reset", async () => {
		const bridge = fakeTransport(true);
		const demo = fakeTransport();
		const client = createAdaptiveClient(bridge, demo, { probeGraceMs: 0 });

		await client.abort();
		await client.abort();
		expect(bridge.calls).toEqual(["workspaces"]);

		client.reset();
		expect(client.mode).toBe("bridge");
		await client.abort();
		expect(bridge.calls).toEqual(["workspaces", "workspaces"]);
		expect(demo.calls).toEqual(["abort", "abort", "abort"]);
	});
});

describe("the password gate", () => {
	it("asks for the auth status without probing the bridge first", async () => {
		const bridge = fakeTransport();
		const client = createAdaptiveClient(bridge, fakeTransport());

		await client.auth();

		// A probe here is `/api/workspaces`, which a password-protected bridge answers 401:
		// the console would paint itself and only then discover it has no session.
		expect(bridge.calls).toEqual(["auth"]);
	});

	it("takes the bridge as its transport once the auth status answers", async () => {
		const bridge = fakeTransport();
		const demo = fakeTransport();
		const client = createAdaptiveClient(bridge, demo);

		await client.auth();
		await client.bootstrap();

		expect(bridge.calls).toEqual(["auth", "bootstrap"]);
		expect(demo.calls).toEqual([]);
		expect(client.mode).toBe("bridge");
	});

	it("logs in and out through the bridge directly", async () => {
		const bridge = fakeTransport();
		const demo = fakeTransport();
		const client = createAdaptiveClient(bridge, demo);

		await client.login("admin");
		await client.logout();

		expect(bridge.calls).toEqual(["login(1)", "logout"]);
		expect(demo.calls).toEqual([]);
	});
});

describe("forwarding", () => {
	it("forwards every console member, once each, to the active transport", async () => {
		const bridge = fakeTransport();
		const client = createAdaptiveClient(bridge, fakeTransport());
		const callable = client as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>;

		const forwarded = forwardedMembers(client);
		expect(forwarded.length).toBeGreaterThan(20);
		for (const member of forwarded) await callable[member]("first", "second");

		expect(bridge.calls.slice(1)).toEqual(forwarded.map((member) => `${member}(2)`));
	});

	it("calls the transport as the receiver, so its own fields are readable", async () => {
		const bridge = fakeTransport();
		const client = createAdaptiveClient(bridge, fakeTransport());

		await client.bootstrap();
		await client.setProviderKey("openai", null);

		expect(bridge.wrongReceivers).toEqual([]);
	});

	it("sends the workspace to the bridge even when the demo is active", async () => {
		const bridge = fakeTransport(true);
		const demo = fakeTransport();
		const client = createAdaptiveClient(bridge, demo, { probeGraceMs: 0 });

		await client.bootstrap();
		client.setWorkspace("/tmp/project");

		expect(bridge.calls).toEqual(["workspaces", "setWorkspace(1)"]);
		expect(demo.calls).toEqual(["bootstrap"]);
	});

	it("sends the session to the bridge even when the demo is active", async () => {
		const bridge = fakeTransport(true);
		const demo = fakeTransport();
		const client = createAdaptiveClient(bridge, demo, { probeGraceMs: 0 });

		await client.bootstrap();
		client.setSession("/sessions/a.jsonl");

		expect(bridge.calls).toEqual(["workspaces", "setSession(1)"]);
		expect(demo.calls).toEqual(["bootstrap"]);
	});

	it("subscribes through the transport it has chosen, not the one it might have", async () => {
		const bridge = fakeTransport(true);
		const demo = fakeTransport();
		const client = createAdaptiveClient(bridge, demo, { probeGraceMs: 0 });

		// The stream is attached only once the transport is decided: an EventSource opened at
		// the bridge before the probe reported "connection lost" on a console that had not
		// asked anything yet, which is the banner a fresh tab used to show for a second.
		client.subscribe(() => {});
		await new Promise((rest) => setTimeout(rest, 0));
		expect(bridge.calls).toEqual(["workspaces"]);
		expect(demo.calls).toEqual(["subscribe(2)"]);

		await client.bootstrap();
		client.subscribe(() => {});
		await new Promise((rest) => setTimeout(rest, 0));
		expect(demo.calls).toEqual(["subscribe(2)", "bootstrap", "subscribe(2)"]);
	});
});
