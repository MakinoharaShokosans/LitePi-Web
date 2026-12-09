/**
 * The bridge's password gate.
 *
 * A bridge bound to a wildcard address holds the operator's shell and credentials, so it
 * refuses to start without a password. The password lives in `litepi.config.json` (or
 * `LITEPI_PASSWORD`); the cookie it issues is an HMAC over a persisted secret, so a bridge
 * restart does not log every device out.
 */

import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import type { IncomingHttpHeaders } from "node:http";
import { dirname, join } from "node:path";

export const AUTH_COOKIE = "litepi_session";
const MAX_AGE_SECONDS = 30 * 24 * 60 * 60;
/** A console password is typed on a phone's keyboard, so it stays short and alphanumeric. */
const PASSWORD_MIN = 4;
const PASSWORD_MAX = 8;
const PASSWORD_SHAPE = /^[A-Za-z0-9]+$/;
const FAILURE_WINDOW_MS = 60_000;
const MAX_FAILURES = 5;

export interface Auth {
	/** False for a loopback bridge with no password: every request is let through. */
	required: boolean;
	password?: string;
	/** HMAC key behind the cookie; persisted next to the state file. */
	secret: string;
}

/** A wildcard bind accepts the machine's every address, so it needs a password. */
export function isWildcardHost(host: string): boolean {
	return host === "0.0.0.0" || host === "::" || host === "[::]";
}

/**
 * Why this configuration cannot start, or `null` when it may.
 *
 * Returning a reason instead of silently tightening the bind is deliberate: a bridge that
 * quietly stays local looks like a broken phone connection, not like a missing password.
 */
export function startupProblem(host: string, password: string | undefined): string | null {
	if (password !== undefined && password.length > 0) {
		if (password.length < PASSWORD_MIN || password.length > PASSWORD_MAX) {
			return `password must be ${PASSWORD_MIN}-${PASSWORD_MAX} characters (got ${password.length})`;
		}
		if (!PASSWORD_SHAPE.test(password)) return "password may only contain letters and digits";
	}
	if (isWildcardHost(host) && (password === undefined || password.length === 0)) {
		return [
			`refusing to listen on ${host} without a password: anyone on the network could drive pi as you.`,
			'  set "password" in litepi.config.json (or LITEPI_PASSWORD), or',
			'  set "host" to 127.0.0.1 to keep the console on this machine.',
		].join("\n");
	}
	return null;
}

async function readSecret(path: string): Promise<string> {
	const existing = await readFile(path, "utf8").catch(() => null);
	const trimmed = existing?.trim() ?? "";
	if (trimmed.length >= 32) return trimmed;
	const secret = randomBytes(48).toString("base64url");
	await mkdir(dirname(path), { recursive: true });
	await writeFile(path, `${secret}\n`, "utf8");
	await chmod(path, 0o600).catch(() => undefined);
	return secret;
}

/** Loads the persisted cookie secret; `stateDir` is the bridge's own directory. */
export async function loadAuth(password: string | undefined, stateDir: string): Promise<Auth> {
	const secret = await readSecret(join(stateDir, "auth-secret"));
	return {
		required: password !== undefined && password.length > 0,
		...(password !== undefined && password.length > 0 ? { password } : {}),
		secret,
	};
}

function tokenOf(auth: Auth): string {
	return createHmac("sha256", auth.secret).update("litepi-session").digest("base64url");
}

function equal(left: string, right: string): boolean {
	const a = Buffer.from(left);
	const b = Buffer.from(right);
	return a.length === b.length && timingSafeEqual(a, b);
}

/** Constant-time, and false when the bridge needs no password at all. */
export function checkPassword(auth: Auth, input: string): boolean {
	if (!auth.required || auth.password === undefined) return false;
	// Hashing both sides keeps the comparison length-constant whatever was typed.
	const given = createHmac("sha256", auth.secret).update(input).digest();
	const expected = createHmac("sha256", auth.secret).update(auth.password).digest();
	return timingSafeEqual(given, expected);
}

function cookies(headers: IncomingHttpHeaders): string[] {
	const raw = headers.cookie;
	if (typeof raw !== "string") return [];
	return raw.split(";").map((part) => part.trim());
}

export function isAuthenticated(auth: Auth, headers: IncomingHttpHeaders): boolean {
	if (!auth.required) return true;
	const token = tokenOf(auth);
	for (const cookie of cookies(headers)) {
		const at = cookie.indexOf("=");
		if (at <= 0) continue;
		if (cookie.slice(0, at) !== AUTH_COOKIE) continue;
		if (equal(cookie.slice(at + 1), token)) return true;
	}
	return false;
}

/** `Set-Cookie` for a successful login. No `Secure`: the default transport is plain HTTP. */
export function sessionCookie(auth: Auth): string {
	return `${AUTH_COOKIE}=${tokenOf(auth)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${MAX_AGE_SECONDS}`;
}

export function clearCookie(): string {
	return `${AUTH_COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0`;
}

// --- login rate limit: five wrong passwords a minute per address -------------

const failures = new Map<string, { count: number; first: number }>();

export function loginBlocked(address: string, now: number = Date.now()): number {
	const record = failures.get(address);
	if (record === undefined) return 0;
	if (now - record.first > FAILURE_WINDOW_MS) {
		failures.delete(address);
		return 0;
	}
	return record.count >= MAX_FAILURES ? FAILURE_WINDOW_MS - (now - record.first) : 0;
}

export function noteFailure(address: string, now: number = Date.now()): void {
	const record = failures.get(address);
	if (record === undefined || now - record.first > FAILURE_WINDOW_MS) {
		failures.set(address, { count: 1, first: now });
		return;
	}
	record.count += 1;
}

export function clearFailures(address: string): void {
	failures.delete(address);
}

/** Replaces the cookie secret, which signs every device out. */
export async function rotateSecret(auth: Auth, stateDir: string): Promise<void> {
	const secret = randomBytes(48).toString("base64url");
	const path = join(stateDir, "auth-secret");
	await mkdir(dirname(path), { recursive: true });
	await writeFile(path, `${secret}\n`, "utf8");
	await chmod(path, 0o600).catch(() => undefined);
	auth.secret = secret;
}
