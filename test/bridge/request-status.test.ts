/**
 * The status a failed request is reported with, and the route boundaries that decide it.
 *
 * A wrong status is invisible in the UI and expensive to debug, so the distinction is
 * pinned here: what the bridge cannot use is 4xx, what the pi process failed at is 502.
 */

import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { HttpError, statusOf } from "../../server/http/http-error.ts";
import * as api from "../../server/http/routes.ts";

/** A context whose pool must not be reached: every case here fails before it is used. */
const UNREACHED = {
	config: { agentDir: "/nonexistent", port: 1, host: "127.0.0.1", cwd: "/w", piBin: "pi", piArgs: [], stateFile: "" },
	pool: {
		open: () => {
			throw new Error("the pool must not be reached by a request that is already invalid");
		},
		get: () => undefined,
	},
} as unknown as api.BridgeContext;

/** Runs a handler expected to fail, and reports the error it threw. */
async function failure(run: () => Promise<unknown>): Promise<HttpError> {
	const error = await run().then(
		() => null,
		(caught: unknown) => caught,
	);
	if (!(error instanceof HttpError)) throw new Error(`expected an HttpError, got ${String(error)}`);
	return error;
}

describe("statusOf", () => {
	it("keeps the status an error carries", () => {
		expect(statusOf(HttpError.badRequest("x"))).toBe(400);
		expect(statusOf(HttpError.refused("x"))).toBe(403);
		expect(statusOf(HttpError.notFound("x"))).toBe(404);
		expect(statusOf(HttpError.conflict("x"))).toBe(409);
		expect(statusOf(HttpError.tooLarge("x"))).toBe(413);
	});

	it("reports anything else as a failure of the process behind the request", () => {
		expect(statusOf(new Error("pi process exited"))).toBe(502);
		expect(statusOf("not even an error")).toBe(502);
	});
});

describe("prompt validation", () => {
	it("refuses an empty prompt with 400", async () => {
		const error = await failure(() => api.prompt(UNREACHED, { cwd: "/w", body: {} }));
		expect(error.status).toBe(400);
		expect(error.message).toBe("message is required");
	});

	it("refuses images that are not an array", async () => {
		expect((await failure(() => api.prompt(UNREACHED, { cwd: "/w", body: { message: "hi", images: "x" } }))).status).toBe(
			400,
		);
	});

	it("refuses more images than one prompt may carry", async () => {
		const images = Array.from({ length: 9 }, () => ({ type: "image", data: "AA", mimeType: "image/png" }));
		expect((await failure(() => api.prompt(UNREACHED, { cwd: "/w", body: { message: "hi", images } }))).status).toBe(400);
	});

	it("refuses files that are not paths", async () => {
		expect((await failure(() => api.prompt(UNREACHED, { cwd: "/w", body: { message: "hi", files: [1] } }))).status).toBe(
			400,
		);
	});
});

describe("opening a workspace in the host file manager", () => {
	it("rejects a directory that is not a registered workspace", async () => {
		const context = { ...UNREACHED, pool: { list: () => [] } } as unknown as api.BridgeContext;
		const error = await failure(() => api.openFolder(context, { cwd: resolve(tmpdir()), body: {} }));
		expect(error.status).toBe(403);
	});

	it("rejects a file before looking up its workspace", async () => {
		const error = await failure(() => api.openFolder(UNREACHED, { cwd: import.meta.filename, body: {} }));
		expect(error.status).toBe(400);
	});
});

describe("other request boundaries", () => {
	it("refuses a model switch without a provider", async () => {
		expect((await failure(() => api.setModel(UNREACHED, { cwd: "/w", body: { id: "m" } }))).status).toBe(400);
	});

	it("refuses a thinking level that is not a string", async () => {
		expect((await failure(() => api.setThinking(UNREACHED, { cwd: "/w", body: {} }))).status).toBe(400);
	});

	it("reports an extension answer for a workspace that is gone as a conflict", async () => {
		const error = await failure(() => api.extensionUi(UNREACHED, { cwd: "/w", body: { id: "e1", value: "x" } }));
		expect(error.status).toBe(409);
	});

	it("refuses a provider payload with a baseUrl that is not a URL", async () => {
		const error = await failure(() =>
			api.saveProviderConfig(UNREACHED, {
				cwd: "/w",
				body: { id: "p", baseUrl: "not a url", api: "openai-completions", models: [{ id: "m" }] },
			}),
		);
		expect(error.status).toBe(400);
	});
});

describe("session lifecycle boundaries", () => {
	it("refuses a project delete the browser did not confirm", async () => {
		const error = await failure(() => api.deleteWorkspace(UNREACHED, { cwd: "/w", body: { path: "/w" } }));
		expect(error.status).toBe(400);
		expect(error.message).toContain("confirm");
	});

	it("refuses a session delete without a path", async () => {
		expect((await failure(() => api.deleteSession(UNREACHED, { cwd: "/w", body: {} }))).status).toBe(400);
	});

	it("answers an empty page when the request names no readable session", async () => {
		expect(await api.messagePage(UNREACHED, { cwd: "/w", body: {} })).toEqual({
			messages: [],
			compactions: [],
			hasMore: false,
			oldestOffset: 0,
			turnOffset: 0,
		});
		expect(await api.messagePage(UNREACHED, { cwd: "/w", session: "/w/ghost.jsonl", body: {} })).toEqual({
			messages: [],
			compactions: [],
			hasMore: false,
			oldestOffset: 0,
			turnOffset: 0,
		});
	});
});
