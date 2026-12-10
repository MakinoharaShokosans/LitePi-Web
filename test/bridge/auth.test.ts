/**
 * The bridge's password gate.
 *
 * This module is the only thing between a LAN peer and the operator's shell, and it had no
 * test at all: eight exported functions, four constants that decide whether the bridge starts,
 * and a cookie whose whole point is that it cannot be forged. The numbers below are literals
 * on purpose — a password length, a failure count and a window are product decisions, and a
 * test that reads them from the module would follow the code wherever it went.
 */

import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import type { IncomingHttpHeaders } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
	AUTH_COOKIE,
	checkPassword,
	clearFailures,
	clearCookie,
	isAuthenticated,
	loadAuth,
	loginBlocked,
	noteFailure,
	rotateSecret,
	sessionCookie,
} from "../../server/http/auth.ts";
import { isWildcardHost, startupProblem } from "../../server/config.ts";

let stateDir: string;

beforeEach(() => {
	stateDir = mkdtempSync(join(tmpdir(), "litepi-auth-"));
});

afterEach(() => {
	rmSync(stateDir, { recursive: true, force: true });
});

/** The `Cookie` header a browser would send back after reading `Set-Cookie`. */
function headerOf(setCookie: string): IncomingHttpHeaders {
	return { cookie: setCookie.split(";")[0] ?? "" };
}

describe("a bridge with no password", () => {
	it("lets every request through, because it is bound to this machine", async () => {
		const auth = await loadAuth(undefined, stateDir);
		expect(auth.required).toBe(false);
		expect(isAuthenticated(auth, {})).toBe(true);
	});

	it("still refuses a typed password, so the login form cannot open it", async () => {
		const auth = await loadAuth(undefined, stateDir);
		expect(checkPassword(auth, "")).toBe(false);
		expect(checkPassword(auth, "anything")).toBe(false);
	});
});

describe("the password", () => {
	it("accepts the configured one and nothing near it", async () => {
		const auth = await loadAuth("admin", stateDir);
		expect(checkPassword(auth, "admin")).toBe(true);
		expect(checkPassword(auth, "admi")).toBe(false);
		expect(checkPassword(auth, "adminn")).toBe(false);
		expect(checkPassword(auth, "Admin")).toBe(false);
		expect(checkPassword(auth, "")).toBe(false);
	});

	it("cannot start on a wildcard address without one", () => {
		const problem = startupProblem("0.0.0.0", undefined);
		expect(problem).toContain("refusing to listen on 0.0.0.0 without a password");
		// Both ways out are named, because the refusal is the only place a person reads them.
		expect(problem).toContain('set "password"');
		expect(problem).toContain('"host" to 127.0.0.1');
	});

	it("may stay on loopback with no password at all", () => {
		expect(startupProblem("127.0.0.1", undefined)).toBeNull();
		expect(startupProblem("::1", undefined)).toBeNull();
	});

	it("keeps a phone-typable shape: four to eight letters or digits", () => {
		expect(startupProblem("0.0.0.0", "abcd")).toBeNull();
		expect(startupProblem("0.0.0.0", "abcdefgh")).toBeNull();
		expect(startupProblem("0.0.0.0", "abc")).toContain("password must be 4-8 characters (got 3)");
		expect(startupProblem("0.0.0.0", "abcdefghi")).toContain("password must be 4-8 characters (got 9)");
		expect(startupProblem("0.0.0.0", "ab-cd")).toBe("password may only contain letters and digits");
	});

	it("treats a wildcard bind as any address that is not loopback", () => {
		expect(isWildcardHost("0.0.0.0")).toBe(true);
		expect(isWildcardHost("[::]")).toBe(true);
		expect(isWildcardHost("localhost")).toBe(false);
		expect(isWildcardHost("127.0.0.1")).toBe(false);
	});
});

describe("the session cookie", () => {
	it("is what the browser is given and what the bridge accepts", async () => {
		const auth = await loadAuth("admin", stateDir);
		const cookie = sessionCookie(auth);

		expect(cookie).toContain(`${AUTH_COOKIE}=`);
		expect(cookie).toContain("HttpOnly");
		expect(cookie).toContain("SameSite=Strict");
		// Thirty days, in seconds: the number a person ends up living with.
		expect(cookie).toContain("Max-Age=2592000");
		expect(isAuthenticated(auth, headerOf(cookie))).toBe(true);
	});

	it("is refused when it was signed with another secret", async () => {
		const mine = await loadAuth("admin", stateDir);
		const otherDir = mkdtempSync(join(tmpdir(), "litepi-auth-other-"));
		try {
			const other = await loadAuth("admin", otherDir);
			expect(isAuthenticated(mine, headerOf(sessionCookie(other)))).toBe(false);
		} finally {
			rmSync(otherDir, { recursive: true, force: true });
		}
	});

	it("survives a restart, because the secret is written down", async () => {
		const first = await loadAuth("admin", stateDir);
		const cookie = sessionCookie(first);

		const restarted = await loadAuth("admin", stateDir);
		expect(isAuthenticated(restarted, headerOf(cookie))).toBe(true);
	});

	it("keeps the secret to the operator's account only", async () => {
		await loadAuth("admin", stateDir);
		const path = join(stateDir, "auth-secret");
		expect(statSync(path).mode & 0o777).toBe(0o600);
		expect(readFileSync(path, "utf8").trim().length).toBeGreaterThanOrEqual(32);
	});

	it("is taken away from every device by a rotation", async () => {
		const auth = await loadAuth("admin", stateDir);
		const cookie = sessionCookie(auth);

		await rotateSecret(auth, stateDir);

		expect(isAuthenticated(auth, headerOf(cookie))).toBe(false);
		expect(isAuthenticated(auth, headerOf(sessionCookie(auth)))).toBe(true);
	});

	it("reads only its own cookie, and tolerates the others", async () => {
		const auth = await loadAuth("admin", stateDir);
		const good = sessionCookie(auth).split(";")[0] ?? "";

		expect(isAuthenticated(auth, { cookie: `theme=dark; ${good}; other=1` })).toBe(true);
		expect(isAuthenticated(auth, { cookie: `theme=dark; other=1` })).toBe(false);
		expect(isAuthenticated(auth, { cookie: `${AUTH_COOKIE}=` })).toBe(false);
		expect(isAuthenticated(auth, {})).toBe(false);
	});

	it("is cleared by an expiry rather than by a deletion only the server knows", () => {
		expect(clearCookie()).toBe(`${AUTH_COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0`);
	});
});

describe("the login throttle", () => {
	const address = "192.0.2.10";
	let now = 1_000_000;

	beforeEach(() => {
		now = 1_000_000;
		clearFailures(address);
	});

	it("starts open", () => {
		expect(loginBlocked(address, now)).toBe(0);
	});

	it("closes for the rest of the minute after five wrong passwords", () => {
		for (let attempt = 0; attempt < 4; attempt += 1) {
			noteFailure(address, now);
			expect(loginBlocked(address, now)).toBe(0);
		}
		noteFailure(address, now);
		expect(loginBlocked(address, now)).toBe(60_000);
		expect(loginBlocked(address, now + 30_000)).toBe(30_000);
	});

	it("reopens on its own once the minute is over", () => {
		for (let attempt = 0; attempt < 5; attempt += 1) noteFailure(address, now);
		expect(loginBlocked(address, now + 60_001)).toBe(0);
		// And the count starts again, rather than staying one attempt from a block.
		noteFailure(address, now + 60_001);
		expect(loginBlocked(address, now + 60_001)).toBe(0);
	});

	it("reopens at once when the password was right", () => {
		for (let attempt = 0; attempt < 5; attempt += 1) noteFailure(address, now);
		clearFailures(address);
		expect(loginBlocked(address, now)).toBe(0);
	});

	it("counts one address at a time", () => {
		for (let attempt = 0; attempt < 5; attempt += 1) noteFailure(address, now);
		expect(loginBlocked("192.0.2.11", now)).toBe(0);
	});
});

describe("the secret file", () => {
	it("is repaired when what is on disk is too short to sign anything", async () => {
		const path = join(stateDir, "auth-secret");
		const before = await loadAuth("admin", stateDir);
		// A truncated file is not a secret: the loader writes a new one instead of trusting it.
		writeFileSync(path, "short\n");

		const after = await loadAuth("admin", stateDir);
		expect(after.secret.length).toBeGreaterThanOrEqual(32);
		expect(after.secret).not.toBe(before.secret);
	});
});
