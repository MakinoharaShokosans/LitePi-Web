/**
 * The decision that lets a request touch the bridge at all.
 *
 * These cases are the ones a browser can reach by pointing a domain at loopback, so they
 * are pinned here rather than left to a manual curl.
 */

import { describe, expect, it } from "vitest";
import { type BridgeBinding, requestRefusal } from "../../server/http/request-guard.ts";

const loopback: BridgeBinding = { host: "127.0.0.1", port: 4319 };
const LAN: BridgeBinding = { host: "192.168.1.5", port: 4319 };
const wildcard: BridgeBinding = { host: "0.0.0.0", port: 4319 };

describe("requestRefusal", () => {
	it("serves a request addressed to the bound loopback address", () => {
		expect(requestRefusal({ host: "127.0.0.1:4319" }, loopback)).toBeNull();
	});

	it("serves the loopback aliases a browser may pick", () => {
		expect(requestRefusal({ host: "localhost:4319" }, loopback)).toBeNull();
		expect(requestRefusal({ host: "[::1]:4319" }, loopback)).toBeNull();
		expect(requestRefusal({ host: "127.0.0.1:4319" }, { host: "localhost", port: 4319 })).toBeNull();
	});

	it("refuses a foreign Host, which is the DNS rebinding case", () => {
		// evil.com resolves to 127.0.0.1, so the request arrives here with its own name.
		const refusal = requestRefusal({ host: "evil.com:4319" }, loopback);
		expect(refusal).toContain("evil.com:4319");
	});

	it("refuses the right name on the wrong port", () => {
		expect(requestRefusal({ host: "127.0.0.1:9999" }, loopback)).toContain("127.0.0.1:9999");
	});

	it("refuses another interface's address on a loopback bind", () => {
		expect(requestRefusal({ host: "192.168.1.9:4319" }, loopback)).not.toBeNull();
	});

	it("serves its own LAN address when that is what it is bound to", () => {
		expect(requestRefusal({ host: "192.168.1.5:4319" }, LAN)).toBeNull();
		expect(requestRefusal({ host: "evil.com:4319" }, LAN)).not.toBeNull();
	});

	it("refuses a request with no Host at all", () => {
		expect(requestRefusal({}, loopback)).toContain("Host");
	});

	it("refuses an unreadable Host instead of throwing", () => {
		expect(requestRefusal({ host: "not a host" }, loopback)).toContain("unreadable");
	});

	it("accepts the default port spelled without a port", () => {
		expect(requestRefusal({ host: "127.0.0.1" }, { host: "127.0.0.1", port: 80 })).toBeNull();
	});

	it("keeps the Origin comparison for a cross-site form post", () => {
		expect(requestRefusal({ host: "127.0.0.1:4319", origin: "https://evil.com" }, loopback)).toContain(
			"cross-origin",
		);
		expect(requestRefusal({ host: "127.0.0.1:4319", origin: "http://127.0.0.1:4319" }, loopback)).toBeNull();
	});

	it("serves an allowlisted origin, which is how a dev proxy reaches the bridge", () => {
		// The page is on :5174 and its POSTs arrive here through the proxy with that Origin
		// while Host is the bridge's own: the equality check alone would refuse them.
		const allow = ["http://127.0.0.1:5174"];
		expect(requestRefusal({ host: "127.0.0.1:4319", origin: "http://127.0.0.1:5174" }, loopback, allow)).toBeNull();
	});

	it("keeps refusing an origin that is not allowlisted", () => {
		const allow = ["http://127.0.0.1:5174"];
		expect(
			requestRefusal({ host: "127.0.0.1:4319", origin: "http://127.0.0.1:5175" }, loopback, allow),
		).toContain("cross-origin");
		expect(requestRefusal({ host: "127.0.0.1:4319", origin: "https://evil.com" }, loopback, allow)).toContain(
			"cross-origin",
		);
	});

	it("still checks Host when an origin is allowlisted", () => {
		// The allowlist widens which page may talk, never which address answers: a rebound
		// name would still be refused by the Host comparison below it.
		expect(
			requestRefusal({ host: "evil.com:4319", origin: "http://127.0.0.1:5174" }, loopback, [
				"http://127.0.0.1:5174",
			]),
		).toContain("Host evil.com:4319");
	});

	it("serves requests without an Origin, which a script sends", () => {
		expect(requestRefusal({ host: "127.0.0.1:4319" }, loopback)).toBeNull();
	});

	it("leaves the host check to Origin when bound to every interface", () => {
		// The operator opted into being reachable, and its addresses are not knowable here.
		expect(requestRefusal({ host: "192.168.1.5:4319" }, wildcard)).toBeNull();
		expect(requestRefusal({ host: "127.0.0.1:4319", origin: "https://evil.com" }, wildcard)).toContain(
			"cross-origin",
		);
	});
});
