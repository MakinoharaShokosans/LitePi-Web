/**
 * The one endpoint the console calls every time a person scrolls up.
 *
 * `transcriptPage` is arithmetic and is covered beside discovery; what was not covered is the
 * route in front of it, where `before` and `limit` arrive as strings from a query and where a
 * number that is out of range has to be a 400 instead of a silently wrong page. The defaults
 * are literals on purpose: a page of thirty and a ceiling of a hundred are what a client is
 * written against, not an implementation detail it should follow.
 */

import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { BridgeContext, BridgeRequest } from "../server/api/context.ts";
import { messagePage } from "../server/api/session/transcript.ts";
import { HttpError } from "../server/http-error.ts";

let agentDir: string;
let sessionFile: string;

function header(id: string, cwd: string): string {
	return `${JSON.stringify({ type: "session", id, timestamp: "2026-01-01T00:00:00.000Z", cwd })}\n`;
}

/** One message entry, numbered so the assertions can name which one they expect. */
function message(index: number, role: "user" | "assistant"): string {
	return `${JSON.stringify({
		type: "message",
		id: `m${index}`,
		timestamp: "2026-01-01T00:00:01.000Z",
		// `timestamp` is epoch milliseconds inside a message, and a message without it is skipped.
		message: { role, content: `message ${index}`, timestamp: 1_767_225_601_000 },
	})}\n`;
}

/** A session of 120 alternated messages, so a page of 30 is never the whole file. */
async function writeSession(count: number): Promise<void> {
	const dir = join(agentDir, "sessions", "proj");
	await mkdir(dir, { recursive: true });
	sessionFile = join(dir, "s.jsonl");
	const body = [header("s", "/tmp/litepi-project")];
	for (let index = 0; index < count; index += 1) body.push(message(index, index % 2 === 0 ? "user" : "assistant"));
	await writeFile(sessionFile, body.join(""));
}

const CONTEXT = (): BridgeContext =>
	({ config: { agentDir }, pool: {} }) as unknown as BridgeContext;

function request(body: Record<string, unknown>, session: string = sessionFile): BridgeRequest {
	return { cwd: "/tmp/litepi-project", session, body };
}

beforeEach(async () => {
	agentDir = await mkdtemp(join(tmpdir(), "litepi-page-"));
	await writeSession(120);
});

afterEach(async () => {
	await rm(agentDir, { recursive: true, force: true });
});

/** The error a request must fail with, as a status and a message. */
async function refusal(body: Record<string, unknown>): Promise<HttpError> {
	const error = await messagePage(CONTEXT(), request(body)).then(
		() => null,
		(caught: unknown) => caught,
	);
	if (!(error instanceof HttpError)) throw new Error(`expected an HttpError, got ${String(error)}`);
	return error;
}

describe("a page of messages", () => {
	it("opens on the newest page of thirty, which is the whole conversation here", async () => {
		const page = await messagePage(CONTEXT(), request({}));
		expect(page.messages).toHaveLength(30);
		expect(page.messages.at(-1)).toMatchObject({ role: "assistant" });
		expect(page.oldestOffset).toBe(90);
		expect(page.hasMore).toBe(true);
		// Three questions were asked before this page, so its first turn is number 46.
		expect(page.turnOffset).toBe(45);
	});

	it("reads an older page that stops where the newer one starts", async () => {
		const page = await messagePage(CONTEXT(), request({ before: 90, limit: 30 }));
		expect(page.oldestOffset).toBe(60);
		expect(page.hasMore).toBe(true);
	});

	it("reaches the start and says there is nothing older", async () => {
		const page = await messagePage(CONTEXT(), request({ before: 30, limit: 30 }));
		expect(page.oldestOffset).toBe(0);
		expect(page.hasMore).toBe(false);
	});

	it("takes a limit as a string, because that is what a query carries", async () => {
		const page = await messagePage(CONTEXT(), request({ before: 90, limit: "10" }));
		expect(page.messages).toHaveLength(10);
		expect(page.oldestOffset).toBe(80);
	});

	it("clamps a limit past its ceiling instead of honouring it", async () => {
		const page = await messagePage(CONTEXT(), request({ limit: 500 }));
		expect(page.messages).toHaveLength(100);
	});
});

describe("a page number that cannot be one", () => {
	it("refuses a before past the last message", async () => {
		const error = await refusal({ before: 121 });
		expect(error.status).toBe(400);
		expect(error.message).toBe("before must be between 0 and 120");
	});

	it("refuses a negative before", async () => {
		expect((await refusal({ before: -1 })).message).toBe("before must be between 0 and 120");
	});

	it("refuses a limit below one", async () => {
		expect((await refusal({ limit: 0 })).message).toBe("limit must be at least 1");
	});

	it("refuses a number that is not a whole number", async () => {
		// A client that sends `30.5` has a bug; rounding it would hide the page it wanted.
		expect((await refusal({ limit: 30.5 })).status).toBe(400);
		expect((await refusal({ before: "ten" })).status).toBe(400);
	});
});

describe("a session with nothing to page", () => {
	it("answers an empty page rather than an error, so a fresh session paints", async () => {
		const page = await messagePage(CONTEXT(), request({}, join(agentDir, "sessions", "proj", "ghost.jsonl")));
		expect(page).toEqual({ messages: [], compactions: [], hasMore: false, oldestOffset: 0, turnOffset: 0 });
	});
});
