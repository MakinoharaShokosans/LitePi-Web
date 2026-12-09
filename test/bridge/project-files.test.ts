/**
 * The project's pi configuration as the panel lists it: which entries exist, which ones pi
 * protects behind project trust, the trust walk-up, and the confined read of one file.
 */

import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readAgentFiles, readProjectFiles, readProjectText, readTrust } from "../../server/pi/project-files.ts";

let root: string;
let project: string;
let agentDir: string;
let outside: string;

beforeEach(async () => {
	root = await mkdtemp(join(tmpdir(), "litepi-project-files-"));
	project = join(root, "project");
	agentDir = join(root, "agent");
	outside = join(root, "outside");
	await mkdir(project, { recursive: true });
	await mkdir(agentDir, { recursive: true });
	await mkdir(outside, { recursive: true });
});

afterEach(async () => {
	await rm(root, { recursive: true, force: true });
});

async function writeTrust(decisions: Record<string, unknown>): Promise<void> {
	await writeFile(join(agentDir, "trust.json"), JSON.stringify(decisions));
}

describe("readProjectFiles", () => {
	it("lists every entry pi looks for, in order, and marks the missing ones", async () => {
		const { files, problems } = await readProjectFiles(project);
		expect(problems).toEqual([]);
		expect(files.map((file) => file.path)).toEqual([
			".pi/settings.json",
			".pi/mcp.json",
			".pi/SYSTEM.md",
			".pi/APPEND_SYSTEM.md",
			"AGENTS.md",
			"AGENTS.override.md",
			".pi/extensions",
			".pi/skills",
			".pi/prompts",
			".pi/themes",
		]);
		for (const file of files) {
			expect(file.exists).toBe(false);
			expect(file.name).toBe(file.path.split("/").at(-1));
			expect(file.absolutePath).toBe(join(project, file.path));
		}
		// A directory still has a count to paint when it is absent.
		expect(files.filter((file) => file.entries !== undefined).map((file) => file.entries)).toEqual([0, 0, 0, 0]);
	});

	it("protects everything under .pi but not the AGENTS context files", async () => {
		const { files } = await readProjectFiles(project);
		const protectedPaths = files.filter((file) => file.protected).map((file) => file.path);
		expect(protectedPaths).toEqual([
			".pi/settings.json",
			".pi/mcp.json",
			".pi/SYSTEM.md",
			".pi/APPEND_SYSTEM.md",
			".pi/extensions",
			".pi/skills",
			".pi/prompts",
			".pi/themes",
		]);
		expect(files.filter((file) => !file.protected).map((file) => file.path)).toEqual(["AGENTS.md", "AGENTS.override.md"]);
	});

	it("reports the size and timestamp of a file and the entry count of a directory", async () => {
		await mkdir(join(project, ".pi", "skills"), { recursive: true });
		await writeFile(join(project, ".pi", "settings.json"), '{\n  "theme": "dark"\n}\n');
		await writeFile(join(project, "AGENTS.md"), "# house rules\n");
		await writeFile(join(project, ".pi", "skills", "review.md"), "review\n");
		await writeFile(join(project, ".pi", "skills", "test.md"), "test\n");

		const { files } = await readProjectFiles(project);
		const settings = files.find((file) => file.path === ".pi/settings.json");
		expect(settings).toMatchObject({ exists: true, bytes: '{\n  "theme": "dark"\n}\n'.length });
		expect(new Date(settings?.updatedAt ?? "").toISOString()).toBe(settings?.updatedAt);

		const agents = files.find((file) => file.path === "AGENTS.md");
		expect(agents).toMatchObject({ exists: true, bytes: "# house rules\n".length, protected: false });

		const skills = files.find((file) => file.path === ".pi/skills");
		expect(skills).toMatchObject({ exists: true, entries: 2 });
		expect(skills?.bytes).toBeUndefined();
		expect(skills?.updatedAt).toBeUndefined();
	});
});

describe("readAgentFiles", () => {
	it("lists the agent directory's files and directories, unprotected, without auth.json", async () => {
		await writeFile(join(agentDir, "SYSTEM.md"), "system\n");
		await writeFile(join(agentDir, "auth.json"), '{"openai":{"type":"api_key","key":"sk-never-listed"}}');
		await mkdir(join(agentDir, "prompts"), { recursive: true });
		await writeFile(join(agentDir, "prompts", "review.md"), "review\n");

		const { agentFiles, problems } = await readAgentFiles(agentDir);
		expect(problems).toEqual([]);
		expect(agentFiles.map((file) => file.path)).toEqual([
			"SYSTEM.md",
			"APPEND_SYSTEM.md",
			"AGENTS.md",
			"prompts",
			"skills",
			"extensions",
			"themes",
		]);
		expect(agentFiles.every((file) => !file.protected)).toBe(true);
		expect(agentFiles.map((file) => file.path)).not.toContain("auth.json");
		expect(agentFiles.find((file) => file.path === "SYSTEM.md")).toMatchObject({ exists: true, bytes: 7 });
		expect(agentFiles.find((file) => file.path === "prompts")).toMatchObject({ exists: true, entries: 1 });
		expect(agentFiles.find((file) => file.path === "skills")).toMatchObject({ exists: false, entries: 0 });
	});
});

describe("readTrust", () => {
	it("is undecided when no trust file exists", async () => {
		const result = await readTrust(agentDir, project);
		expect(result).toEqual({ trust: "undecided", trustFile: join(agentDir, "trust.json"), problems: [] });
	});

	it("reads a decision saved for the project itself", async () => {
		await writeTrust({ [project]: true });
		expect((await readTrust(agentDir, project)).trust).toBe("trusted");

		await writeTrust({ [project]: false });
		expect((await readTrust(agentDir, project)).trust).toBe("declined");
	});

	it("applies a decision saved for a parent directory to the project below it", async () => {
		await writeTrust({ [root]: true });
		expect((await readTrust(agentDir, project)).trust).toBe("trusted");
		await writeTrust({ [root]: false });
		expect((await readTrust(agentDir, project)).trust).toBe("declined");
	});

	it("treats a null entry as inherit-from-parent and keeps walking up", async () => {
		// What pi writes for the child when the user picks "Trust parent folder".
		await writeTrust({ [root]: true, [project]: null });
		expect((await readTrust(agentDir, project)).trust).toBe("trusted");
	});

	it("lets the closest saved decision win: a declined project under a trusted parent", async () => {
		await writeTrust({ [root]: true, [project]: false });
		expect((await readTrust(agentDir, project)).trust).toBe("declined");
	});

	it("compares paths in their resolved form", async () => {
		await writeTrust({ [`${project}/.`]: true });
		expect((await readTrust(agentDir, join(project, "sub", ".."))).trust).toBe("trusted");
	});

	it("reports a file that is not JSON, or not an object, and stays undecided", async () => {
		await writeFile(join(agentDir, "trust.json"), "{ not json");
		const broken = await readTrust(agentDir, project);
		expect(broken.trust).toBe("undecided");
		expect(broken.problems).toHaveLength(1);
		expect(broken.problems[0]).toContain("trust.json");

		await writeFile(join(agentDir, "trust.json"), "[true]");
		const array = await readTrust(agentDir, project);
		expect(array.trust).toBe("undecided");
		expect(array.problems).toHaveLength(1);
	});

	it("reports a value that is neither true, false, nor null", async () => {
		await writeFile(join(agentDir, "trust.json"), JSON.stringify({ [root]: true, [project]: "yes" }));
		const result = await readTrust(agentDir, project);
		expect(result.trust).toBe("undecided");
		expect(result.problems).toHaveLength(1);
		expect(result.problems[0]).toContain("expected true, false, or null");
	});
});

describe("readProjectText", () => {
	it("returns the text, its byte size, and its absolute path, with the BOM stripped", async () => {
		await mkdir(join(project, ".pi"), { recursive: true });
		const bom = Buffer.from([0xef, 0xbb, 0xbf]);
		const body = Buffer.from("# system\n");
		await writeFile(join(project, ".pi", "SYSTEM.md"), Buffer.concat([bom, body]));

		const file = await readProjectText(agentDir, project, ".pi/SYSTEM.md");
		expect(file).toEqual({
			path: join(project, ".pi", "SYSTEM.md"),
			text: "# system\n",
			bytes: bom.length + body.length,
		});
	});

	it("refuses a path that climbs out of the project", async () => {
		await writeFile(join(outside, "secret.md"), "secret");
		await expect(readProjectText(agentDir, project, "../outside/secret.md")).rejects.toMatchObject({
			status: 403,
			message: expect.stringContaining("climbs out of the project"),
		});
	});

	it("refuses an absolute path outside the project", async () => {
		await writeFile(join(outside, "secret.md"), "secret");
		await expect(readProjectText(agentDir, project, join(outside, "secret.md"))).rejects.toMatchObject({
			status: 403,
			message: expect.stringContaining("outside the project"),
		});
	});

	it("refuses a project file that is not part of pi's configuration", async () => {
		await writeFile(join(project, "notes.md"), "notes");
		await expect(readProjectText(agentDir, project, "notes.md")).rejects.toMatchObject({
			status: 403,
			message: expect.stringContaining("not part of the project's pi configuration"),
		});
	});

	it("refuses a configuration file that is a symlink out of the project", async () => {
		await mkdir(join(project, ".pi"), { recursive: true });
		await writeFile(join(outside, "secret.md"), "secret");
		await symlink(join(outside, "secret.md"), join(project, ".pi", "SYSTEM.md"));
		await expect(readProjectText(agentDir, project, ".pi/SYSTEM.md")).rejects.toMatchObject({
			status: 403,
			message: expect.stringContaining("outside the project"),
		});
	});

	it("reports a missing file and a directory as not found", async () => {
		await expect(readProjectText(agentDir, project, ".pi/settings.json")).rejects.toMatchObject({ status: 404 });
		await mkdir(join(project, ".pi", "skills"), { recursive: true });
		await expect(readProjectText(agentDir, project, ".pi/skills")).rejects.toMatchObject({ status: 404 });
	});

	it("reads a file at the 200 KB cap and refuses one over it", async () => {
		await mkdir(join(project, ".pi"), { recursive: true });
		await writeFile(join(project, ".pi", "APPEND_SYSTEM.md"), "x".repeat(200 * 1024));
		expect(await readProjectText(agentDir, project, ".pi/APPEND_SYSTEM.md")).toMatchObject({ bytes: 200 * 1024 });

		await writeFile(join(project, ".pi", "APPEND_SYSTEM.md"), "x".repeat(200 * 1024 + 1));
		await expect(readProjectText(agentDir, project, ".pi/APPEND_SYSTEM.md")).rejects.toMatchObject({
			status: 413,
			message: expect.stringContaining("larger than 200 KB"),
		});
	});
});
