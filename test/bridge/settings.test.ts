/**
 * Writing the default model into pi's `settings.json`: the three leaves the console knows,
 * one leaf written without disturbing the rest, and a hand-edited file that only ever shows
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
} from "../../server/pi/settings.ts";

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
	it("names the agent's file or the project's own .pi file, and needs a cwd for the project", () => {
		expect(settingsPath(agentDir, null, "agent")).toBe(join(agentDir, "settings.json"));
		expect(settingsPath(agentDir, projectDir, "project")).toBe(join(projectDir, ".pi", "settings.json"));
		expect(() => settingsPath(agentDir, null, "project")).toThrow(
			expect.objectContaining({ status: 400 }),
		);
	});
});

describe("readSettings", () => {
	it("reports a missing file as absent, with only the table's defaults in effect", async () => {
		const snapshot = await readSettings(agentDir, null, "agent");
		expect(snapshot).toMatchObject({
			scope: "agent",
			exists: false,
			problems: [],
			unknownKeys: [],
			schemaUrl: SETTINGS_SCHEMA_URL,
		});
		expect(snapshot.fields.map((field) => field.path)).toEqual([
			"defaultProvider",
			"defaultModel",
			"defaultThinkingLevel",
		]);
		// A field with no default of its own stays out of `values` instead of reading null.
		expect(snapshot.values).toEqual({ defaultThinkingLevel: "medium" });
	});

	it("reads the file's own values and names unlisted keys once, at their top-most level", async () => {
		await writeAgentFile(
			JSON.stringify({
				defaultModel: "claude-sonnet-4",
				theme: "dark",
				terminal: { showImages: false, imageWidthCells: 40 },
				retry: { maxRetries: 5 },
			}),
		);
		const snapshot = await readSettings(agentDir, null, "agent");
		expect(snapshot.exists).toBe(true);
		expect(snapshot.values).toEqual({
			defaultModel: "claude-sonnet-4",
			defaultThinkingLevel: "medium",
		});
		expect(snapshot.unknownKeys.sort()).toEqual(["retry", "terminal", "theme"]);
		expect(snapshot.unknownKeys).not.toContain("terminal.showImages");
	});

	it("reports a value of the wrong kind and falls back to the field's default", async () => {
		await writeAgentFile(JSON.stringify({ defaultModel: 7, defaultThinkingLevel: "extreme" }));
		const snapshot = await readSettings(agentDir, null, "agent");
		expect(snapshot.values.defaultThinkingLevel).toBe("medium");
		expect("defaultModel" in snapshot.values).toBe(false);
		expect(snapshot.problems).toHaveLength(2);
		expect(snapshot.problems[0]).toContain("defaultModel");
		expect(snapshot.problems[0]).toContain("字符串");
		expect(snapshot.problems[1]).toContain("defaultThinkingLevel");
		expect(snapshot.problems[1]).toContain("以下之一");
	});

	it("reports a broken file and a non-object file instead of throwing", async () => {
		const path = await writeAgentFile("{ this is not json");
		let snapshot = await readSettings(agentDir, null, "agent");
		expect(snapshot.exists).toBe(true);
		expect(snapshot.problems).toHaveLength(1);
		expect(snapshot.problems[0]).toContain(path);
		expect(snapshot.values).toEqual({ defaultThinkingLevel: "medium" });

		await writeAgentFile(JSON.stringify(["defaultModel"]));
		snapshot = await readSettings(agentDir, null, "agent");
		expect(snapshot.exists).toBe(true);
		expect(snapshot.problems).toHaveLength(1);
		expect(snapshot.problems[0]).toContain("数组");
	});
});

describe("writeSettingsPatch", () => {
	it("writes one leaf, keeps every unlisted key around it, and deletes a leaf on null", async () => {
		await writeAgentFile(
			JSON.stringify({
				defaultProvider: "anthropic",
				theme: "dark",
				terminal: { showImages: false },
				retry: { maxRetries: 5, baseDelayMs: 100 },
			}),
		);
		const snapshot = await writeSettingsPatch(agentDir, null, "agent", {
			defaultModel: "claude-sonnet-4",
			defaultProvider: null,
		});

		expect(snapshot.values).toEqual({
			defaultModel: "claude-sonnet-4",
			defaultThinkingLevel: "medium",
		});
		// Unknown keys survive whole, nested objects included; the deleted leaf leaves its
		// siblings alone.
		expect(await readAgentFile()).toEqual({
			theme: "dark",
			terminal: { showImages: false },
			retry: { maxRetries: 5, baseDelayMs: 100 },
			defaultModel: "claude-sonnet-4",
			$schema: SETTINGS_SCHEMA_URL,
		});
	});

	it("writes owner-only JSON with a trailing newline, adding $schema once and never replacing one", async () => {
		await writeSettingsPatch(agentDir, null, "agent", { defaultThinkingLevel: "high" });

		const path = join(agentDir, "settings.json");
		const text = await readFile(path, "utf8");
		expect(text.endsWith("}\n")).toBe(true);
		expect(text).toContain('\n  "$schema": "');
		expect((await stat(path)).mode & 0o777).toBe(0o600);
		expect(await readdir(agentDir)).toEqual(["settings.json"]);

		const custom = "https://example.test/settings.schema.json";
		await writeAgentFile(JSON.stringify({ $schema: custom }));
		await writeSettingsPatch(agentDir, null, "agent", { defaultThinkingLevel: "low" });
		expect((await readAgentFile()).$schema).toBe(custom);
	});

	it("writes the project's .pi file, not the agent's, when the scope says project", async () => {
		await writeSettingsPatch(agentDir, projectDir, "project", { defaultModel: "gpt-5" });

		const file = JSON.parse(
			await readFile(join(projectDir, ".pi", "settings.json"), "utf8"),
		) as Record<string, unknown>;
		expect(file).toEqual({ defaultModel: "gpt-5", $schema: SETTINGS_SCHEMA_URL });
		await expect(readdir(agentDir)).resolves.toEqual([]);
	});

	it("writes nothing for an empty patch, so no file appears", async () => {
		const snapshot = await writeSettingsPatch(agentDir, null, "agent", {});
		expect(snapshot.exists).toBe(false);
		await expect(readdir(agentDir)).resolves.toEqual([]);
	});

	it("rejects a value the descriptor cannot accept", async () => {
		await expect(
			writeSettingsPatch(agentDir, null, "agent", { defaultThinkingLevel: "sometimes" }),
		).rejects.toMatchObject({ status: 400 });
		await expect(
			writeSettingsPatch(agentDir, null, "agent", { defaultModel: 5 }),
		).rejects.toMatchObject({ status: 400 });
		await expect(readdir(agentDir)).resolves.toEqual([]);
	});

	it("refuses a key the table does not list, leaving the file untouched", async () => {
		const before = JSON.stringify({ theme: "dark" });
		await writeAgentFile(before);

		await expect(
			writeSettingsPatch(agentDir, null, "agent", { theme: "light" }),
		).rejects.toMatchObject({ status: 400 });

		await expect(readFile(join(agentDir, "settings.json"), "utf8")).resolves.toBe(before);
		await expect(readdir(agentDir)).resolves.toEqual(["settings.json"]);
	});

	it("refuses to overwrite a file it cannot parse", async () => {
		await writeAgentFile("{ nope");
		await expect(
			writeSettingsPatch(agentDir, null, "agent", { defaultModel: "claude-sonnet-4" }),
		).rejects.toMatchObject({ status: 400 });
		await expect(readFile(join(agentDir, "settings.json"), "utf8")).resolves.toBe("{ nope");
	});
});
