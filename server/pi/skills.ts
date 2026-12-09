/**
 * The skills pi would advertise in a workspace, and the text behind one of them.
 *
 * The panel answers two questions with this: which skills pi finds here, and what one of
 * them says. So discovery is described rather than enforced — a skill pi would refuse to
 * load is still listed, with the reason in its own `problems`, because "pi will not load
 * this" is the line the console has to print. Only a directory that cannot be listed at all
 * becomes a top-level problem.
 */

import { readdir, readFile, realpath, stat } from "node:fs/promises";
import type { Dirent } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve, sep } from "node:path";
import type { SkillSource, SkillView } from "../../shared/types.ts";
import { HttpError } from "../http/http-error.ts";

/** pi's own directory inside a project, where a workspace keeps its skills. */
const PI_DIR = ".pi";
/** The Agent Skills locations, which pi also supports. */
const AGENTS_DIR = ".agents";

const SKILL_FILE = "SKILL.md";
const SKILLS_DIR = "skills";

/** A skills tree is a few dozen files; anything deeper or larger is a wrong path. */
const MAX_DEPTH = 4;
const MAX_SKILLS = 500;

/** The composer's inline cap, for the same reason: an instruction file is small or it is broken. */
const MAX_TEXT_BYTES = 200 * 1024;

/** The Agent Skills limits pi validates against. */
const MAX_NAME_CHARS = 64;
const MAX_DESCRIPTION_CHARS = 1024;
const NAME_CHARS = /^[a-z0-9-]+$/;

const SOURCE_ORDER: Record<SkillSource, number> = { agent: 0, project: 1 };

/** One directory pi scans for skills, and how its entries are reported. */
interface SkillRoot {
	dir: string;
	source: SkillSource;
	/** True when pi skips it until the project is trusted. */
	protected: boolean;
}

/** What the walk collected so far, since the recursion cannot return every skill itself. */
interface ScanState {
	skills: SkillView[];
	/** Problems with a directory rather than with one skill. */
	problems: string[];
	capped: boolean;
}

/** Text without a leading byte-order mark, which a hand-saved file often carries. */
function stripBom(text: string): string {
	return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

function errorCode(error: unknown): string | undefined {
	return typeof error === "object" && error !== null && "code" in error ? String(error.code) : undefined;
}

function errorMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

/**
 * The directories `readSkills` scans, in the order pi discovers them.
 *
 * Agent locations come first and are unprotected; the project's own locations come last and
 * are protected, because a skill can tell the model to run scripts and pi loads neither
 * until the project is trusted.
 */
async function skillRoots(agentDir: string, cwd: string): Promise<SkillRoot[]> {
	const roots: SkillRoot[] = [
		{ dir: join(resolve(agentDir), SKILLS_DIR), source: "agent", protected: false },
		{ dir: join(homedir(), AGENTS_DIR, SKILLS_DIR), source: "agent", protected: false },
		{ dir: join(resolve(cwd), PI_DIR, SKILLS_DIR), source: "project", protected: true },
	];
	for (const dir of await ancestorDirs(cwd)) {
		roots.push({ dir: join(dir, AGENTS_DIR, SKILLS_DIR), source: "project", protected: true });
	}
	return roots;
}

/**
 * `cwd` and its ancestors, up to and including the repository root.
 *
 * pi reads `.agents/skills` from the working directory upward and stops at the repository
 * once it finds one: above that point the directory belongs to a different checkout, and its
 * skills are not this project's. A `.git` entry may be a directory or, in a worktree, a file.
 */
async function ancestorDirs(cwd: string): Promise<string[]> {
	const dirs: string[] = [];
	for (let dir = resolve(cwd); ; ) {
		dirs.push(dir);
		if ((await stat(join(dir, ".git")).catch(() => null)) !== null) break;
		const parent = dirname(dir);
		if (parent === dir) break;
		dir = parent;
	}
	return dirs;
}

/** Whether `target` is `root` itself or lies below it. */
function isInside(root: string, target: string): boolean {
	return target === root || target.startsWith(root + sep);
}

/** Why `name` breaks the Agent Skills rule, or `null` when it fits. */
function nameProblem(name: string): string | null {
	if (name.length > MAX_NAME_CHARS) {
		return `name "${name}" is longer than ${MAX_NAME_CHARS} characters (${name.length})`;
	}
	if (!NAME_CHARS.test(name)) return `name "${name}" must use lowercase letters, digits and hyphens only`;
	if (name.startsWith("-") || name.endsWith("-")) return `name "${name}" must not start or end with a hyphen`;
	if (name.includes("--")) return `name "${name}" must not contain two hyphens in a row`;
	return null;
}

/** A frontmatter value without the quotes a hand-written file often wraps it in. */
function unquote(value: string): string {
	const quote = value[0];
	if (value.length >= 2 && (quote === '"' || quote === "'") && value.endsWith(quote)) return value.slice(1, -1);
	return value;
}

/**
 * The `name` and `description` a skill file declares.
 *
 * Those are two single-line values, so this reads those two lines and ignores the rest
 * rather than pulling a YAML parser in for them. A file that does not open with `---` has no
 * frontmatter at all; one that opens with it and never closes it is reported as
 * `unterminated`, which is the case pi cannot read either.
 */
function parseFrontmatter(text: string): { name?: string; description?: string; unterminated: boolean } {
	const lines = text.split(/\r?\n/);
	if (lines[0]?.trim() !== "---") return { unterminated: false };

	const fields: { name?: string; description?: string } = {};
	for (let index = 1; index < lines.length; index += 1) {
		const line = lines[index];
		if (line.trim() === "---") return { ...fields, unterminated: false };
		const match = /^(name|description)\s*:\s*(.*)$/.exec(line);
		if (match === null) continue;
		fields[match[1] as "name" | "description"] = unquote(match[2].trim());
	}
	return { ...fields, unterminated: true };
}

/**
 * One discovered skill, described as pi would see it.
 *
 * A file that cannot be read is still a skill here: it keeps its directory or file name and
 * an empty description, so the console can say why pi would skip it instead of dropping it.
 */
async function describeSkill(filePath: string, root: SkillRoot, declared: boolean): Promise<SkillView> {
	const problems: string[] = [];
	const info = await stat(filePath).catch(() => null);
	const skill: SkillView = {
		// A skill directory's name is its directory; a standalone file's is its stem.
		name: declared ? basename(dirname(filePath)) : basename(filePath, ".md"),
		description: "",
		path: filePath,
		source: root.source,
		protected: root.protected,
		bytes: info?.size ?? 0,
		problems,
	};
	if (info !== null) skill.updatedAt = info.mtime.toISOString();

	let text: string;
	try {
		text = await readFile(filePath, "utf8");
	} catch (error) {
		problems.push(`cannot read ${basename(filePath)}: ${errorMessage(error)}`);
		return skill;
	}

	const frontmatter = parseFrontmatter(stripBom(text));
	if (frontmatter.unterminated) {
		problems.push("frontmatter is not closed by a second --- line, so pi cannot read its name and description");
		return skill;
	}
	if (frontmatter.name !== undefined && frontmatter.name !== "") skill.name = frontmatter.name;
	if (frontmatter.description !== undefined) skill.description = frontmatter.description;

	const problem = nameProblem(skill.name);
	if (problem !== null) problems.push(problem);
	if (skill.description.trim() === "") {
		problems.push("no description: pi will not load it");
	} else if (skill.description.length > MAX_DESCRIPTION_CHARS) {
		problems.push(
			`description is ${skill.description.length} characters, more than the ${MAX_DESCRIPTION_CHARS} Agent Skills allows`,
		);
	}
	return skill;
}

/** One more skill for the result, or a note that the scan reached its cap. */
function keep(state: ScanState, skill: SkillView): void {
	if (state.skills.length >= MAX_SKILLS) {
		state.capped = true;
		return;
	}
	state.skills.push(skill);
}

/**
 * Every skill under `dir`, in name order.
 *
 * A directory holding `SKILL.md` is one skill and the walk stops there: its supporting files
 * are not skills however they are named. Standalone `.md` files count only at the top of a
 * skills directory, where pi reads them as skills rather than as bundled references.
 */
async function scanSkillDirectory(dir: string, depth: number, root: SkillRoot, state: ScanState): Promise<void> {
	if (state.capped) return;
	const entries = await readdir(dir, { withFileTypes: true }).catch((error: unknown) => {
		// No directory yet is the normal state: a workspace that has no skills has no such path.
		if (errorCode(error) !== "ENOENT") state.problems.push(`cannot list ${dir}: ${errorMessage(error)}`);
		return null;
	});
	if (entries === null) return;

	const sorted: Dirent[] = [...entries].sort((left, right) => left.name.localeCompare(right.name));
	if (sorted.some((entry) => entry.name === SKILL_FILE && entry.isFile())) {
		keep(state, await describeSkill(join(dir, SKILL_FILE), root, true));
		return;
	}

	for (const entry of sorted) {
		if (state.capped) return;
		// pi skips these too, and a skill tree should not drag `.git` or a dependency's
		// markdown instructions into the listing.
		if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
		const absolute = join(dir, entry.name);
		if (entry.isDirectory()) {
			if (depth + 1 <= MAX_DEPTH) await scanSkillDirectory(absolute, depth + 1, root, state);
			continue;
		}
		if (depth !== 0 || !entry.isFile() || !entry.name.endsWith(".md")) continue;
		keep(state, await describeSkill(absolute, root, false));
	}
}

/**
 * The first skill found under a name keeps it, as in pi: a collision is reported on the
 * later entry, which names the winner so the console can point at the file that won.
 */
function markDuplicates(skills: SkillView[]): void {
	const winners = new Map<string, SkillView>();
	for (const skill of skills) {
		const winner = winners.get(skill.name);
		if (winner === undefined) {
			winners.set(skill.name, skill);
			continue;
		}
		skill.problems.push(
			`duplicate name "${skill.name}": the ${winner.source} skill ${winner.path} was found first and keeps it`,
		);
	}
}

/** Agent skills first, then the project's, each group by name. */
function compareSkills(left: SkillView, right: SkillView): number {
	const group = SOURCE_ORDER[left.source] - SOURCE_ORDER[right.source];
	return group !== 0 ? group : left.name.localeCompare(right.name);
}

/**
 * Every skill pi would find for this agent directory and workspace.
 *
 * The same directory can be reached twice — `$HOME/.agents/skills` is both the home location
 * and an ancestor of a workspace under home — so each resolved root is scanned once, and the
 * first mention (the agent one) decides how its entries are reported.
 */
export async function readSkills(
	agentDir: string,
	cwd: string,
): Promise<{ skills: SkillView[]; problems: string[] }> {
	const state: ScanState = { skills: [], problems: [], capped: false };
	const scanned = new Set<string>();
	for (const root of await skillRoots(agentDir, cwd)) {
		const dir = resolve(root.dir);
		if (scanned.has(dir)) continue;
		scanned.add(dir);
		await scanSkillDirectory(dir, 0, root, state);
		if (state.capped) break;
	}
	if (state.capped) state.problems.push(`found ${MAX_SKILLS} skills, so the scan stopped there`);

	markDuplicates(state.skills);
	state.skills.sort(compareSkills);
	return { skills: state.skills, problems: state.problems };
}

/**
 * The text of one skill file, for the panel's read-only viewer.
 *
 * The browser names the file, so it is confined to the directories `readSkills` scans: a
 * `..` segment, an absolute path elsewhere, or a symlink pointing out of them is refused
 * rather than read. A skill can sit in the agent directory, in `~/.agents`, or in the
 * project or one of its ancestors, so all of those roots are allowed and nothing else is.
 */
export async function readSkillText(
	agentDir: string,
	cwd: string,
	path: string,
): Promise<{ path: string; text: string; bytes: number }> {
	if (path.split(/[\\/]/).includes("..")) {
		throw HttpError.refused(`refusing to read a path that climbs out of the skills directories: ${path}`);
	}
	const target = resolve(path);
	const roots = (await skillRoots(agentDir, cwd)).map((root) => resolve(root.dir));
	if (!roots.some((root) => isInside(root, target))) {
		throw HttpError.refused(`refusing to read a file outside the skills directories: ${path}`);
	}

	const info = await stat(target).catch(() => null);
	if (info === null || !info.isFile()) throw HttpError.notFound(`no such skill file: ${path}`);

	// A skill directory can hold a symlink to anywhere, and `resolve` stops at the link, so
	// the real path has to be checked once the target is known to exist.
	const realTarget = await realpath(target).catch(() => target);
	const realRoots = await Promise.all(roots.map((root) => realpath(root).catch(() => root)));
	if (!realRoots.some((root) => isInside(root, realTarget))) {
		throw HttpError.refused(`refusing to read a file outside the skills directories: ${path}`);
	}

	if (info.size > MAX_TEXT_BYTES) {
		throw HttpError.tooLarge(`${path} is larger than ${MAX_TEXT_BYTES / 1024} KB and was not read`);
	}
	const buffer = await readFile(target);
	return { path: target, text: stripBom(buffer.toString("utf8")), bytes: buffer.byteLength };
}
