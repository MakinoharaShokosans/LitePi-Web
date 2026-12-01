/**
 * The two values the bridge stamps on every request: the session header and the `cwd`
 * parameter. Both are file paths a header or query cannot hold raw, so a dropped
 * percent-encoding breaks every call from a workspace with a space or CJK in its name.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { BridgeCore } from "../web/src/api/bridge.ts";
import { createRequests } from "../web/src/api/bridge-requests.ts";

const SESSION = "/home/用户/My Project/.pi/sessions/a b.jsonl";
const WORKSPACE = "/home/用户/My Project";
const HEADER = "X-Pi-Session";

/**
 * A header value must be printable ASCII that decodes back to the path: a raw space ends
 * the value early, and a raw CJK code point is not a legal ISO-8859-1 header byte.
 */
function expectEncodedHeaderValue(headers: Record<string, string> | undefined, path: string): void {
	const value = headers?.[HEADER] ?? "";
	expect(value).not.toContain(" ");
	expect(value).not.toContain("/");
	expect(value).toMatch(/^[\x21-\x7E]+$/);
	expect(decodeURIComponent(value)).toBe(path);
}

type SentRequest = { path: string; init: RequestInit | undefined };

/** Stubs `fetch` with a healthy JSON response and records what each call carried. */
function stubFetch(): SentRequest[] {
	const sent: SentRequest[] = [];
	vi.stubGlobal("fetch", (path: string, init?: RequestInit) => {
		sent.push({ path, init });
		return Promise.resolve(
			new Response(JSON.stringify({ ok: true }), {
				status: 200,
				headers: { "Content-Type": "application/json" },
			}),
		);
	});
	return sent;
}

const headersOf = (init: RequestInit | undefined): Record<string, string> =>
	(init?.headers as Record<string, string> | undefined) ?? {};

afterEach(() => {
	vi.unstubAllGlobals();
});

describe("BridgeCore session header", () => {
	it("sends no header at all before a session is chosen", () => {
		expect(new BridgeCore().headers()).toEqual({});
	});

	it("percent-encodes a session path holding spaces, slashes and CJK", () => {
		const bridge = new BridgeCore();
		bridge.setSession(SESSION);
		const headers = bridge.headers();
		expect(Object.keys(headers)).toEqual([HEADER]);
		expectEncodedHeaderValue(headers, SESSION);
	});

	it("stops sending the header once the session is cleared", () => {
		const bridge = new BridgeCore();
		bridge.setSession(SESSION);
		bridge.setSession(null);
		expect(bridge.headers()).toEqual({});
	});
});

describe("BridgeCore workspace scoping", () => {
	it("leaves a path unchanged before a workspace is chosen", () => {
		expect(new BridgeCore().scoped("/api/bootstrap")).toBe("/api/bootstrap");
	});

	it("appends the workspace as an encoded cwd parameter", () => {
		const bridge = new BridgeCore();
		bridge.setWorkspace(WORKSPACE);
		const scoped = bridge.scoped("/api/bootstrap");
		expect(scoped.endsWith(`?cwd=${encodeURIComponent(WORKSPACE)}`)).toBe(true);
		// Through a URL, the way the bridge reads it back off the query string.
		const url = new URL(decodeURIComponent(scoped), "http://127.0.0.1:4319");
		expect(url.searchParams.get("cwd")).toBe(WORKSPACE);
	});
});

describe("BridgeCore transport", () => {
	it("sends the encoded session header on a GET", async () => {
		const sent = stubFetch();
		const bridge = new BridgeCore();
		bridge.setWorkspace(WORKSPACE);
		bridge.setSession(SESSION);

		await expect(bridge.get("/api/bootstrap")).resolves.toEqual({ ok: true });

		expect(sent).toHaveLength(1);
		expect(sent[0]?.path).toBe(`/api/bootstrap?cwd=${encodeURIComponent(WORKSPACE)}`);
		expectEncodedHeaderValue(headersOf(sent[0]?.init), SESSION);
	});

	it("appends the workspace to a path that already carries a query", () => {
		const bridge = new BridgeCore();
		bridge.setWorkspace(WORKSPACE);

		// `/api/messages` reads one older page and needs its own `before`/`limit`: the workspace
		// is a second parameter, not the first, so it cannot own the `?`.
		const scoped = bridge.scoped("/api/messages?before=30&limit=30");
		const url = new URL(scoped, "http://bridge.invalid");

		expect(scoped.startsWith("/api/messages?before=30&limit=30&cwd=")).toBe(true);
		expect(url.searchParams.get("before")).toBe("30");
		expect(url.searchParams.get("limit")).toBe("30");
		expect(url.searchParams.get("cwd")).toBe(WORKSPACE);
	});

	it("merges the workspace into a POST body and still sends the session header", async () => {
		const sent = stubFetch();
		const bridge = new BridgeCore();
		bridge.setWorkspace(WORKSPACE);
		bridge.setSession(SESSION);

		await expect(bridge.post("/api/prompt", { text: "hi" })).resolves.toEqual({ ok: true });

		const init = sent[0]?.init;
		// A POST carries the workspace in its body, so the path stays bare.
		expect(sent[0]?.path).toBe("/api/prompt");
		expect(init?.method).toBe("POST");
		expect(JSON.parse(String(init?.body))).toEqual({ text: "hi", cwd: WORKSPACE });
		expect(headersOf(init)["Content-Type"]).toBe("application/json");
		expectEncodedHeaderValue(headersOf(init), SESSION);
	});
});

describe("paging an older transcript", () => {
	it("carries its own query, so it stays a URL whether or not a workspace is selected", async () => {
		const sent = stubFetch();
		const core = new BridgeCore();

		// Before a workspace is chosen the path is used as written: it has to be a valid URL on
		// its own, not one that borrows the `?` the workspace would have supplied.
		await createRequests(core).messagePage(60, 30);
		expect(sent[0]?.path).toBe("/api/messages?before=60&limit=30");

		core.setWorkspace(WORKSPACE);
		await createRequests(core).messagePage(60, 30);
		expect(sent[1]?.path).toBe(`/api/messages?before=60&limit=30&cwd=${encodeURIComponent(WORKSPACE)}`);
	});
});
