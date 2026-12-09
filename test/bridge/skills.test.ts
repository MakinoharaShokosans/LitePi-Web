/**
 * The skills pi would advertise in a workspace: where they are found, what the frontmatter
 * is read as, and how one skill file is opened without leaving those directories.
 */

import { chmod, mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readSkills, readSkillText } from "../../server/pi/skills.ts";

let root: string;
let project: string;
let agentDir: string;
let home: string;
let outside: string;

beforeEach(async () => {
	root = await mkdtemp(join(tmpdir(), "litepi-skills-"));
	project = join(root, "project");
	agentDir = join(root, "agent");
	home = join(root, "home");
	outside = join(root, "outside");
	for (const dir of [project, agentDir, home, outside]) await mkdir(dir, { recursive: true });
	// `~/.agents/skills` is read from `homedir()`, so the scan sees only what this test built.
	vi.stubEnv("HOME", home);
});

afterEach(async () => {
	vi.unstubAllEnvs();
	await rm(root, { recursive: true, force: true });
});

/** A skill directory with a `SKILL.md` holding `frontmatter` and `body`. */
async function writeSkill(
	dir: string,
	frontmatter: string,
	body = "# instructions\n",
): Promise<{ path: string; bytes: number }> {
	await mkdir(dir, { recursive: true });
	const content = `---\n${frontmatter}\n---\n\n${body}`;
	const path = join(dir, "SKILL.md");
	await writeFile(path, content);
	return { path, bytes: Buffer.byteLength(content) };
}

/** A standalone `.md` file directly inside a skills directory. */
async function writeStandalone(dir: string, name: string, content: string): Promise<string> {
	await mkdir(dir, { recursive: true });
	const path = join(dir, name);
	await writeFile(path, content);
	return path;
}

function skillsDir(...from: string[]): string {
	return join(...from, "skills");
}

describe("readSkills", () => {
	it("finds a skill in a subdirectory and one nested several levels down", async () => {
		const pdf = await writeSkill(
			join(skillsDir(agentDir), "pdf"),
			"name: pdf-tools\ndescription: Extract text from PDFs. Use when reading a PDF.",
		);
		await writeSkill(
			join(skillsDir(agentDir), "tools", "nested", "lint"),
			"name: lint\ndescription: Check a change before committing.",
		);

		const { skills, problems } = await readSkills(agentDir, project);
		expect(problems).toEqual([]);
		expect(skills.map((skill) => skill.name)).toEqual(["lint", "pdf-tools"]);
		expect(skills.map((skill) => skill.source)).toEqual(["agent", "agent"]);
		expect(skills.every((skill) => !skill.protected)).toBe(true);

		const found = skills.find((skill) => skill.name === "pdf-tools");
		expect(found).toMatchObject({
			path: pdf.path,
			bytes: pdf.bytes,
			description: "Extract text from PDFs. Use when reading a PDF.",
			problems: [],
		});
		expect(new Date(found?.updatedAt ?? "").toISOString()).toBe(found?.updatedAt);
	});

	it("treats a directory holding SKILL.md as one skill and does not descend into it", async () => {
		await writeSkill(join(skillsDir(agentDir), "tools"), "name: tools\ndescription: Shared helpers.");
		// A bundled reference that happens to be a skill of its own is not one here.
		await writeSkill(
			join(skillsDir(agentDir), "tools", "vendor", "other"),
			"name: other\ndescription: Should not be listed.",
		);

		const { skills } = await readSkills(agentDir, project);
		expect(skills.map((skill) => skill.name)).toEqual(["tools"]);
		expect(skills[0]?.path).toBe(join(skillsDir(agentDir), "tools", "SKILL.md"));
	});

	it("counts a standalone .md at the top of a skills directory but not one nested deeper", async () => {
		await writeStandalone(join(skillsDir(agentDir)), "quick.md", "---\ndescription: One-file skill.\n---\n\nDo it.\n");
		await writeStandalone(
			join(skillsDir(agentDir), "group"),
			"notes.md",
			"---\ndescription: A bundled reference, not a skill.\n---\n",
		);

		const { skills } = await readSkills(agentDir, project);
		expect(skills.map((skill) => skill.name)).toEqual(["quick"]);
		expect(skills[0]).toMatchObject({ description: "One-file skill.", problems: [] });
	});

	it("lists a SKILL.md without frontmatter and says pi will not load it", async () => {
		await mkdir(join(skillsDir(agentDir), "bare"), { recursive: true });
		const path = join(skillsDir(agentDir), "bare", "SKILL.md");
		await writeFile(path, "# bare\n\nNo frontmatter here.\n");

		const { skills } = await readSkills(agentDir, project);
		expect(skills).toHaveLength(1);
		expect(skills[0]).toMatchObject({
			name: "bare",
			description: "",
			path,
			problems: ["no description: pi will not load it"],
		});
	});

	it("strips quotes from name and description and ignores the other frontmatter fields", async () => {
		await writeSkill(
			join(skillsDir(agentDir), "quoted"),
			[
				'name: "quoted-skill"',
				"description: 'Extracts text. Use when reading a document.'",
				"license: MIT",
				"compatibility: node >= 22",
				"metadata:",
				"  owner: someone",
				"allowed-tools: [read, bash]",
				"disable-model-invocation: true",
			].join("\n"),
		);

		const { skills } = await readSkills(agentDir, project);
		expect(skills).toHaveLength(1);
		expect(skills[0]).toMatchObject({
			name: "quoted-skill",
			description: "Extracts text. Use when reading a document.",
			problems: [],
		});
	});

	it("reports a skill with no description, because pi will not load one", async () => {
		await writeSkill(join(skillsDir(agentDir), "silent"), "name: silent");
		await writeSkill(join(skillsDir(agentDir), "blank"), "name: blank\ndescription:   ");

		const { skills } = await readSkills(agentDir, project);
		expect(skills.map((skill) => skill.description)).toEqual(["", ""]);
		for (const skill of skills) expect(skill.problems).toEqual(["no description: pi will not load it"]);
	});

	it("reports every way a name breaks the Agent Skills rule", async () => {
		await writeSkill(join(skillsDir(agentDir), "spaced"), "name: Bad Name\ndescription: spaces.");
		await writeSkill(join(skillsDir(agentDir), "double"), "name: double--hyphen\ndescription: double hyphen.");
		await writeSkill(join(skillsDir(agentDir), "leading"), "name: -leading\ndescription: leading hyphen.");
		await writeSkill(join(skillsDir(agentDir), "long"), `name: ${"a".repeat(65)}\ndescription: too long.`);

		const { skills } = await readSkills(agentDir, project);
		const problemOf = (name: string) => skills.find((skill) => skill.name === name)?.problems ?? [];
		expect(problemOf("Bad Name")).toEqual(['name "Bad Name" must use lowercase letters, digits and hyphens only']);
		expect(problemOf("double--hyphen")).toEqual(['name "double--hyphen" must not contain two hyphens in a row']);
		expect(problemOf("-leading")).toEqual(['name "-leading" must not start or end with a hyphen']);
		expect(problemOf("a".repeat(65))).toEqual([`name "${"a".repeat(65)}" is longer than 64 characters (65)`]);
	});

	it("reports a description longer than 1024 characters and accepts one at the limit", async () => {
		await writeSkill(join(skillsDir(agentDir), "limit"), `name: limit\ndescription: ${"x".repeat(1024)}`);
		await writeSkill(join(skillsDir(agentDir), "over"), `name: over\ndescription: ${"x".repeat(1025)}`);

		const { skills } = await readSkills(agentDir, project);
		expect(skills.find((skill) => skill.name === "limit")?.problems).toEqual([]);
		expect(skills.find((skill) => skill.name === "over")?.problems).toEqual([
			"description is 1025 characters, more than the 1024 Agent Skills allows",
		]);
	});

	it("keeps the first skill found when two sources share a name", async () => {
		const winner = await writeSkill(
			join(skillsDir(agentDir), "pdf"),
			"name: pdf-tools\ndescription: The agent's own PDF tool.",
		);
		const loser = await writeSkill(
			join(skillsDir(project, ".pi"), "pdf"),
			"name: pdf-tools\ndescription: The project's PDF tool.",
		);

		const { skills } = await readSkills(agentDir, project);
		expect(skills).toHaveLength(2);
		expect(skills[0]).toMatchObject({ path: winner.path, source: "agent", problems: [] });
		expect(skills[1]).toMatchObject({ path: loser.path, source: "project", protected: true });
		expect(skills[1]?.problems).toEqual([`duplicate name "pdf-tools": the agent skill ${winner.path} was found first and keeps it`]);
	});

	it("lists a SKILL.md that cannot be read and says why", async () => {
		const { path } = await writeSkill(join(skillsDir(agentDir), "locked"), "name: locked\ndescription: Locked.");
		await chmod(path, 0o000);

		const { skills } = await readSkills(agentDir, project);
		expect(skills).toHaveLength(1);
		expect(skills[0]).toMatchObject({ name: "locked", description: "" });
		expect(skills[0]?.problems).toHaveLength(1);
		expect(skills[0]?.problems[0]).toContain("cannot read SKILL.md:");
		expect(skills[0]?.bytes).toBeGreaterThan(0);
	});

	it("lists a SKILL.md whose frontmatter is never closed", async () => {
		await mkdir(join(skillsDir(agentDir), "open"), { recursive: true });
		await writeFile(join(skillsDir(agentDir), "open", "SKILL.md"), "---\nname: open\ndescription: never closed\n");

		const { skills } = await readSkills(agentDir, project);
		expect(skills).toHaveLength(1);
		expect(skills[0]).toMatchObject({ name: "open", description: "" });
		expect(skills[0]?.problems).toEqual([
			"frontmatter is not closed by a second --- line, so pi cannot read its name and description",
		]);
	});

	it("returns nothing, without throwing, when no skills directory exists", async () => {
		expect(await readSkills(agentDir, project)).toEqual({ skills: [], problems: [] });
	});

	it("orders agent skills first, then the project's, each group by name", async () => {
		await writeSkill(join(skillsDir(agentDir), "zeta"), "name: zeta-agent\ndescription: z.");
		await writeSkill(join(skillsDir(agentDir), "beta"), "name: beta-agent\ndescription: b.");
		await writeSkill(join(skillsDir(project, ".pi"), "delta"), "name: zeta-project\ndescription: d.");
		await writeSkill(join(skillsDir(project, ".pi"), "alpha"), "name: alpha-project\ndescription: a.");

		const { skills } = await readSkills(agentDir, project);
		expect(skills.map((skill) => skill.name)).toEqual(["beta-agent", "zeta-agent", "alpha-project", "zeta-project"]);
		expect(skills.map((skill) => skill.protected)).toEqual([false, false, true, true]);
	});

	it("finds ~/.agents/skills as an agent source", async () => {
		// The stubbed HOME is what makes `~/.agents/skills` land inside this test's temp tree.
		expect(homedir()).toBe(home);
		const { path } = await writeSkill(
			join(skillsDir(home, ".agents")),
			"name: home-skill\ndescription: Lives in the Agent Skills location.",
		);

		const { skills } = await readSkills(agentDir, project);
		expect(skills).toEqual([
			{
				name: "home-skill",
				description: "Lives in the Agent Skills location.",
				path,
				source: "agent",
				protected: false,
				bytes: Buffer.byteLength(`---\nname: home-skill\ndescription: Lives in the Agent Skills location.\n---\n\n# instructions\n`),
				updatedAt: expect.any(String),
				problems: [],
			},
		]);
	});

	it("finds .agents/skills in the workspace and its ancestors, stopping at the repository root", async () => {
		const repo = join(project, "repo");
		const cwd = join(repo, "sub", "deep");
		await mkdir(join(repo, ".git"), { recursive: true });
		await mkdir(cwd, { recursive: true });
		const fromRepo = await writeSkill(
			join(skillsDir(repo, ".agents")),
			"name: repo-skill\ndescription: Declared at the repository root.",
		);
		// Above the repository root: another checkout's skills are not this project's.
		await writeSkill(
			join(skillsDir(project, ".agents")),
			"name: above-skill\ndescription: Should not be listed.",
		);
		const fromPi = await writeSkill(
			join(skillsDir(cwd, ".pi")),
			"name: here-skill\ndescription: Declared in the working directory.",
		);

		const { skills } = await readSkills(agentDir, cwd);
		expect(skills.map((skill) => [skill.name, skill.path, skill.protected])).toEqual([
			["here-skill", fromPi.path, true],
			["repo-skill", fromRepo.path, true],
		]);
	});

	it("stops the walk four levels below a skills directory", async () => {
		await writeSkill(join(skillsDir(agentDir), "l1", "l2", "l3", "l4"), "name: four-deep\ndescription: Found.");
		await writeSkill(
			join(skillsDir(agentDir), "l1", "l2", "l3", "l4", "l5"),
			"name: five-deep\ndescription: Too deep.",
		);

		const { skills } = await readSkills(agentDir, project);
		expect(skills.map((skill) => skill.name)).toEqual(["four-deep"]);
	});
});

describe("readSkillText", () => {
	it("returns the text, its byte size, and its absolute path, with the BOM stripped", async () => {
		const { path } = await writeSkill(join(skillsDir(agentDir), "pdf"), "name: pdf-tools\ndescription: PDFs.", "# pdf\n");
		const bom = Buffer.from([0xef, 0xbb, 0xbf]);
		const body = Buffer.from("---\nname: pdf-tools\ndescription: PDFs.\n---\n");
		await writeFile(path, Buffer.concat([bom, body]));

		expect(await readSkillText(agentDir, project, path)).toEqual({
			path,
			text: body.toString("utf8"),
			bytes: bom.length + body.length,
		});
	});

	it("reads a skill from the project's pi directory and from an ancestor .agents/skills", async () => {
		const repo = join(project, "repo");
		const cwd = join(repo, "sub");
		await mkdir(join(repo, ".git"), { recursive: true });
		await mkdir(cwd, { recursive: true });
		const fromPi = await writeSkill(join(skillsDir(cwd, ".pi")), "name: here\ndescription: Here.");
		const fromAncestor = await writeSkill(join(skillsDir(repo, ".agents")), "name: above\ndescription: Above.");

		expect((await readSkillText(agentDir, cwd, fromPi.path)).text).toContain("name: here");
		expect((await readSkillText(agentDir, cwd, fromAncestor.path)).text).toContain("name: above");
	});

	it("refuses a path outside the directories readSkills scans", async () => {
		const secret = join(outside, "secret.md");
		await writeFile(secret, "secret");
		await expect(readSkillText(agentDir, project, secret)).rejects.toMatchObject({
			status: 403,
			message: expect.stringContaining("outside the skills directories"),
		});

		// Inside the project, but not in one of its skills directories.
		const notes = join(project, "notes.md");
		await writeFile(notes, "notes");
		await expect(readSkillText(agentDir, project, notes)).rejects.toMatchObject({ status: 403 });
	});

	it("refuses a path that climbs out of the skills directories", async () => {
		const skill = await writeSkill(join(skillsDir(agentDir), "pdf"), "name: pdf\ndescription: PDFs.");
		const climbing = `${skill.path}/../../../outside/secret.md`;
		await expect(readSkillText(agentDir, project, climbing)).rejects.toMatchObject({
			status: 403,
			message: expect.stringContaining("climbs out of the skills directories"),
		});
	});

	it("refuses a skill file that is a symlink out of the skills directories", async () => {
		const secret = join(outside, "secret.md");
		await writeFile(secret, "secret");
		await mkdir(join(skillsDir(agentDir), "linked"), { recursive: true });
		const link = join(skillsDir(agentDir), "linked", "SKILL.md");
		await symlink(secret, link);

		await expect(readSkillText(agentDir, project, link)).rejects.toMatchObject({
			status: 403,
			message: expect.stringContaining("outside the skills directories"),
		});
	});

	it("reports a missing file and a directory as not found", async () => {
		await expect(readSkillText(agentDir, project, join(skillsDir(agentDir), "gone", "SKILL.md"))).rejects.toMatchObject({
			status: 404,
			message: expect.stringContaining("no such skill file"),
		});

		const dir = join(skillsDir(agentDir), "pdf");
		await mkdir(dir, { recursive: true });
		await expect(readSkillText(agentDir, project, dir)).rejects.toMatchObject({ status: 404 });
	});

	it("reads a file at the 200 KB cap and refuses one over it", async () => {
		const path = await writeStandalone(join(skillsDir(agentDir)), "big.md", "x".repeat(200 * 1024));
		expect(await readSkillText(agentDir, project, path)).toMatchObject({ bytes: 200 * 1024 });

		await writeFile(path, "x".repeat(200 * 1024 + 1));
		await expect(readSkillText(agentDir, project, path)).rejects.toMatchObject({
			status: 413,
			message: expect.stringContaining("larger than 200 KB"),
		});
	});
});
