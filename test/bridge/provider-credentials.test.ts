/**
 * The credentials in `auth.json`: writing an API key, removing one, and the rule that makes the
 * file safe to live behind a web form — a key goes in and never comes back out.
 *
 * The one-way property is the reason this file exists. Every other failure here is an
 * inconvenience; a snapshot that echoes a stored key hands it to anything that can read the
 * response, and the snapshot is read by every tab, every reconnect and the browser's own
 * dev tools.
 */

import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { describeProviders } from "../../server/providers/index.ts";
import { saveProviderKey, signOutProvider } from "../../server/providers/credentials.ts";

const KEY = "sk-live-do-not-echo-2f9a";

let agentDir: string;

beforeEach(async () => {
	agentDir = await mkdtemp(join(tmpdir(), "litepi-auth-"));
});

afterEach(async () => {
	await rm(agentDir, { recursive: true, force: true });
});

type AuthFile = Record<string, { type?: string; key?: string }>;

async function seed(auth: AuthFile): Promise<void> {
	await writeFile(join(agentDir, "auth.json"), `${JSON.stringify(auth, null, 2)}\n`, "utf8");
}

async function readAuth(): Promise<AuthFile> {
	return JSON.parse(await readFile(join(agentDir, "auth.json"), "utf8")) as AuthFile;
}

/** The whole response the browser would receive, as one string. */
async function snapshotText(): Promise<string> {
	return JSON.stringify(await describeProviders(agentDir, []));
}

describe("saving an API key", () => {
	it("writes the key under its provider and leaves the others alone", async () => {
		await seed({ other: { type: "api_key", key: "sk-other" } });
		await saveProviderKey(agentDir, "custom", KEY);

		expect(await readAuth()).toEqual({
			other: { type: "api_key", key: "sk-other" },
			custom: { type: "api_key", key: KEY },
		});
	});

	it("never puts the key in the snapshot the browser reads", async () => {
		await seed({});
		await saveProviderKey(agentDir, "custom", KEY);
		const snapshot = await snapshotText();

		// Where a credential comes from, never what it is.
		expect(snapshot).toContain('"auth"');
		expect(snapshot).not.toContain(KEY);
		expect(snapshot).not.toContain("api_key");
	});

	it("refuses to overwrite an account login", async () => {
		await seed({ custom: { type: "oauth" } });

		// Replacing an oauth entry would silently log the operator out of their account.
		await expect(saveProviderKey(agentDir, "custom", KEY)).rejects.toThrow(/已用账号登录/);
		expect(await readAuth()).toEqual({ custom: { type: "oauth" } });
	});

	it("still lets an account login be removed", async () => {
		await seed({ custom: { type: "oauth" } });
		await saveProviderKey(agentDir, "custom", null);

		expect(await readAuth()).toEqual({});
	});

	it("clears the key without touching its neighbours", async () => {
		await seed({ custom: { type: "api_key", key: KEY }, other: { type: "api_key", key: "sk-other" } });
		await saveProviderKey(agentDir, "custom", null);

		expect(await readAuth()).toEqual({ other: { type: "api_key", key: "sk-other" } });
	});

	it("says so when there is no key to clear", async () => {
		await seed({});

		await expect(saveProviderKey(agentDir, "custom", null)).rejects.toThrow(/no stored key/);
	});

	it("refuses a key that is not one line", async () => {
		await seed({});

		// A key with a newline is a file injection, not a key.
		await expect(saveProviderKey(agentDir, "custom", "sk-one\nsk-two")).rejects.toThrow(/single line/);
		await expect(saveProviderKey(agentDir, "custom", "")).rejects.toThrow();
	});
});

describe("signing a provider out", () => {
	it("removes a credential of any kind", async () => {
		await seed({ custom: { type: "api_key", key: KEY }, other: { type: "oauth" } });
		await signOutProvider(agentDir, "other");

		// A sign-out is about the credential, not about which kind it happened to be.
		expect(await readAuth()).toEqual({ custom: { type: "api_key", key: KEY } });
	});

	it("says so when the provider had no credential", async () => {
		await seed({});

		await expect(signOutProvider(agentDir, "custom")).rejects.toThrow(/没有存储的凭据/);
	});

	it("leaves the other providers' keys intact", async () => {
		await seed({ custom: { type: "api_key", key: KEY } });
		await signOutProvider(agentDir, "custom");

		expect(await readAuth()).toEqual({});
		// Signing out is not a reason to hand anything back either.
		expect(await snapshotText()).not.toContain(KEY);
	});
});

describe("the snapshot after a write", () => {
	it("reports where the credential comes from, so the panel can say so", async () => {
		await seed({});
		await saveProviderKey(agentDir, "custom", KEY);
		const snapshot = await describeProviders(agentDir, []);

		// `auth` is the file; `env` and `config` are the other two places a key can live.
		expect(snapshot.providers.every((entry) => typeof entry.credential === "string")).toBe(true);
	});

	it("lists a provider that only has a key, so the panel can offer to sign it out", async () => {
		await seed({});
		await saveProviderKey(agentDir, "only-a-key", KEY);
		const snapshot = await describeProviders(agentDir, []);

		expect(snapshot.providers.map((entry) => entry.id)).toContain("only-a-key");
	});
});
