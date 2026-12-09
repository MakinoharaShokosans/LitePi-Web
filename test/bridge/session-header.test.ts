/**
 * The `X-Pi-Session` header: paths are Unicode, header values are ISO-8859-1, so the
 * path travels percent-encoded. A bad encoding is a client error, not a 500.
 */

import { describe, expect, it } from "vitest";
import { sessionFromHeaders } from "../../server/http/session-header.ts";

describe("sessionFromHeaders", () => {
	it("decodes a path with non-Latin-1 characters", () => {
		const path = "/home/u/Projects/Pi-个人CodingAgent/x.jsonl";
		expect(sessionFromHeaders({ "x-pi-session": encodeURIComponent(path) })).toBe(path);
	});

	it("decodes a path that is already plain ASCII", () => {
		expect(sessionFromHeaders({ "x-pi-session": encodeURIComponent("/a/b.jsonl") })).toBe("/a/b.jsonl");
	});

	it("treats a missing or blank header as no session", () => {
		expect(sessionFromHeaders({})).toBeUndefined();
		expect(sessionFromHeaders({ "x-pi-session": "   " })).toBeUndefined();
	});

	it("rejects a header that is not valid percent-encoding", () => {
		expect(() => sessionFromHeaders({ "x-pi-session": "%E4%B8" })).toThrow(/not a valid path/);
	});
});
