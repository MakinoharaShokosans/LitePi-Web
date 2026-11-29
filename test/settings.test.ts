/**
 * Editing pi's `settings.json` from the dialog: defaults when the file is silent, one
 * leaf written without disturbing the rest, and a hand-edited file that only ever shows
 * up as problems rather than as a failed request.
 */

import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
	SETTINGS_SCHEMA_URL,
	readSettings,
	settingsPath,
	writeSettingsPatch,
} from "../server/settings.ts";

let root: string;
let agentDir: string;
let projectDir: string;

beforeEach(async () => {
	root = await mkdtemp(join(tmpdir(), "litepi-settings-"));
	agentDir = join(root, "agent");
	projectDir = join(root, "project");
	await mkdir(agentDir, { recursive: true });
	await mkdir(projectDir, { recursive: true });
});

afterEach(async () => {
	await rm(root, { recursive: true, force: true });
});

/** Writes the agent's `settings.json` with exactly the text given. */
async function writeAgentFile(text: string): Promise<string> {
	const path = join(agentDir, "settings.json");
	await writeFile(path, text);
	return path;
}

async function readAgentFile(): Promise<Record<string, unknown>> {
	const text = await readFile(join(agentDir, "settings.json"), "utf8");
	return JSON.parse(text) as Record<string, unknown>;
}

describe("settingsPath", () => {
	it("names the agent directory's file or the project's own .pi file", () => {
		expect(settingsPath(agentDir, null, "agent")).toBe(join(agentDir, "settings.json"));
		expect(settingsPath(agentDir, projectDir, "project")).toBe(join(projectDir, ".pi", "settings.json"));
	});

	it("refuses a project scope without a cwd", () => {
		expect(() => settingsPath(agentDir, null, "project")).toThrow(
			expect.objectContaining({ status: 400 }),
		);
	});
});

describe("readSettings", () => {
	it("reports a missing file as absent and every default as in effect", async () => {
		const snapshot = await readSettings(agentDir, null, "agent");
		expect(snapshot).toMatchObject({ scope: "agent", exists: false, problems: [], unknownKeys: [] });
		expect(snapshot.values).toMatchObject({
			defaultThinkingLevel: "medium",
			hideThinkingBlock: false,
			"retry.maxRetries": 3,
			"compaction.reserveTokens": 16384,
			defaultTools: ["read", "bash", "edit", "write"],
		});
		// A field with no default of its own stays out of `values` instead of reading null.
		expect("defaultProvider" in snapshot.values).toBe(false);
	});

	it("reads a nested leaf without inventing its siblings", async () => {
		await writeAgentFile(JSON.stringify({ retry: { maxRetries: 5 } }));
		const snapshot = await readSettings(agentDir, null, "agent");
		expect(snapshot.values["retry.maxRetries"]).toBe(5);
		expect(snapshot.values["retry.baseDelayMs"]).toBe(2000);
		expect(snapshot.problems).toEqual([]);
	});

	it("reports a value of the wrong kind and falls back to its default", async () => {
		await writeAgentFile(JSON.stringify({ retry: { maxRetries: "5" }, hideThinkingBlock: true }));
		const snapshot = await readSettings(agentDir, null, "agent");
		expect(snapshot.values["retry.maxRetries"]).toBe(3);
		expect(snapshot.values.hideThinkingBlock).toBe(true);
		expect(snapshot.problems).toHaveLength(1);
		expect(snapshot.problems[0]).toContain("retry.maxRetries");
		expect(snapshot.problems[0]).toContain("数字");
	});

	it("reports a broken file instead of throwing, with the defaults in effect", async () => {
		const path = await writeAgentFile("{ this is not json");
		const snapshot = await readSettings(agentDir, null, "agent");
		expect(snapshot.exists).toBe(true);
		expect(snapshot.problems).toHaveLength(1);
		expect(snapshot.problems[0]).toContain(path);
		expect(snapshot.values["retry.maxRetries"]).toBe(3);
	});

	it("reports a JSON file that is not an object", async () => {
		await writeAgentFile(JSON.stringify(["retry"]));
		const snapshot = await readSettings(agentDir, null, "agent");
		expect(snapshot.exists).toBe(true);
		expect(snapshot.problems).toHaveLength(1);
		expect(snapshot.problems[0]).toContain("数组");
	});

	it("names each unmanaged key once, at its top-most level", async () => {
		await writeAgentFile(
			JSON.stringify({
				theme: "dark",
				terminal: { showImages: false, imageWidthCells: 40 },
				thinkingBudgets: { low: 1024 },
				compaction: { enabled: false, modelOverrides: { "anthropic/x": 1 } },
			}),
		);
		const snapshot = await readSettings(agentDir, null, "agent");
		expect(snapshot.unknownKeys.sort()).toEqual([
			"compaction.modelOverrides",
			"terminal",
			"theme",
			"thinkingBudgets",
		]);
		expect(snapshot.unknownKeys).not.toContain("terminal.showImages");
		expect(snapshot.unknownKeys).not.toContain("compaction.enabled");
	});
});

describe("writeSettingsPatch", () => {
	it("keeps unmanaged keys around the leaf it writes", async () => {
		await writeAgentFile(JSON.stringify({ theme: "dark", retry: { maxRetries: 5, baseDelayMs: 100 } }));
		const snapshot = await writeSettingsPatch(agentDir, null, "agent", { "retry.maxRetries": 7 });

		expect(snapshot.values["retry.maxRetries"]).toBe(7);
		expect(snapshot.values["retry.baseDelayMs"]).toBe(100);
		const file = await readAgentFile();
		expect(file).toMatchObject({ theme: "dark", retry: { maxRetries: 7, baseDelayMs: 100 } });
	});

	it("deletes a leaf when the patch says null", async () => {
		await writeAgentFile(JSON.stringify({ shellPath: "/bin/zsh", shellCommandPrefix: "set -e;" }));
		await writeSettingsPatch(agentDir, null, "agent", { shellPath: null });

		const file = await readAgentFile();
		expect(file).toEqual({ shellCommandPrefix: "set -e;", $schema: SETTINGS_SCHEMA_URL });
	});

	it("adds $schema once and never replaces a schema the file already names", async () => {
		await writeSettingsPatch(agentDir, null, "agent", { hideThinkingBlock: true });
		expect((await readAgentFile()).$schema).toBe(SETTINGS_SCHEMA_URL);

		const custom = "https://example.test/settings.schema.json";
		await writeAgentFile(JSON.stringify({ $schema: custom }));
		await writeSettingsPatch(agentDir, null, "agent", { hideThinkingBlock: false });
		expect((await readAgentFile()).$schema).toBe(custom);
	});

	it("writes owner-only JSON with a trailing newline and no temporary file", async () => {
		await writeSettingsPatch(agentDir, null, "agent", { "retry.maxRetries": 4 });

		const path = join(agentDir, "settings.json");
		const text = await readFile(path, "utf8");
		expect(text.endsWith("}\n")).toBe(true);
		expect(text).toContain('\n  "$schema": "');
		expect((await stat(path)).mode & 0o777).toBe(0o600);
		expect(await readdir(agentDir)).toEqual(["settings.json"]);
	});

	it("creates the project's .pi directory when the project scope is written", async () => {
		await writeSettingsPatch(agentDir, projectDir, "project", { "compaction.enabled": false });

		const file = JSON.parse(
			await readFile(join(projectDir, ".pi", "settings.json"), "utf8"),
		) as Record<string, unknown>;
		expect(file).toEqual({ compaction: { enabled: false }, $schema: SETTINGS_SCHEMA_URL });
	});

	it("writes nothing for an empty patch, so no file appears", async () => {
		const snapshot = await writeSettingsPatch(agentDir, null, "agent", {});
		expect(snapshot.exists).toBe(false);
		await expect(readdir(agentDir)).resolves.toEqual([]);
	});

	it("rejects an enum value outside the field's options", async () => {
		await expect(
			writeSettingsPatch(agentDir, null, "agent", { steeringMode: "sometimes" }),
		).rejects.toMatchObject({ status: 400 });
	});

	it("rejects a number that is out of range, a numeric string, and NaN", async () => {
		for (const value of [21, "3", Number.NaN, Number.POSITIVE_INFINITY]) {
			await expect(
				writeSettingsPatch(agentDir, null, "agent", { "retry.maxRetries": value }),
			).rejects.toMatchObject({ status: 400 });
		}
		await expect(readdir(agentDir)).resolves.toEqual([]);
	});

	it("rejects a boolean mismatch and an unknown path", async () => {
		await expect(
			writeSettingsPatch(agentDir, null, "agent", { hideThinkingBlock: "yes" }),
		).rejects.toMatchObject({ status: 400 });
		await expect(
			writeSettingsPatch(agentDir, null, "agent", { "terminal.showImages": false }),
		).rejects.toMatchObject({ status: 400 });
	});

	it("rejects an agent-only field in a project file but accepts it in the agent file", async () => {
		await expect(
			writeSettingsPatch(agentDir, projectDir, "project", { httpProxy: "http://127.0.0.1:7890" }),
		).rejects.toMatchObject({ status: 400 });
		// Deleting is not an escape hatch either: pi ignores the key there entirely.
		await expect(
			writeSettingsPatch(agentDir, projectDir, "project", { httpProxy: null }),
		).rejects.toMatchObject({ status: 400 });
		await expect(
			writeSettingsPatch(agentDir, null, "agent", { httpProxy: "http://127.0.0.1:7890" }),
		).resolves.toMatchObject({ values: { httpProxy: "http://127.0.0.1:7890" } });
	});

	it("refuses to overwrite a file it cannot parse", async () => {
		await writeAgentFile("{ nope");
		await expect(
			writeSettingsPatch(agentDir, null, "agent", { hideThinkingBlock: true }),
		).rejects.toMatchObject({ status: 400 });
		await expect(readFile(join(agentDir, "settings.json"), "utf8")).resolves.toBe("{ nope");
	});
});
