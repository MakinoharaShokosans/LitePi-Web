/**
 * The pi configuration a project carries, read-only.
 *
 * The panel answers one question with it: what will pi load here, and does the project's
 * trust decision let it? So each entry is described rather than opened (size, timestamp,
 * entry count), and anything that cannot be read becomes a line in `problems` instead of
 * a thrown error — the console still has to say what pi would do with a broken file.
 */

import { readdir, readFile, realpath, stat } from "node:fs/promises";
import { basename, dirname, join, resolve, sep } from "node:path";
import type { ProjectFileView } from "../../shared/types.ts";
import { HttpError } from "../http/http-error.ts";
import { describeJsonError } from "../http/json-error.ts";

/** pi's own directory inside a project. */
const PI_DIR = ".pi";

/**
 * Everything pi looks for in a project, in the order the panel paints it: the settings
 * files, then the system-prompt files, then the two context files pi reads without any
 * trust decision, then the resource directories.
 */
const PROJECT_PATHS = [
	`${PI_DIR}/settings.json`,
	`${PI_DIR}/mcp.json`,
	`${PI_DIR}/SYSTEM.md`,
	`${PI_DIR}/APPEND_SYSTEM.md`,
	"AGENTS.md",
	"AGENTS.override.md",
	`${PI_DIR}/extensions`,
	`${PI_DIR}/skills`,
	`${PI_DIR}/prompts`,
	`${PI_DIR}/themes`,
] as const;

/** The agent directory's prompt files and resource directories, which apply everywhere. */
const AGENT_PATHS = ["SYSTEM.md", "APPEND_SYSTEM.md", "AGENTS.md", "prompts", "skills", "extensions", "themes"] as const;

/** pi's resource directories; every other listed path is a file. */
const DIRECTORY_NAMES = new Set(["extensions", "skills", "prompts", "themes"]);

/** The composer's inline cap, for the same reason: a config file is small or it is broken. */
const MAX_TEXT_BYTES = 200 * 1024;

const TRUST_FILE = "trust.json";

type ProjectTrust = "trusted" | "declined" | "undecided";

function isDirectoryPath(relPath: string): boolean {
	return DIRECTORY_NAMES.has(basename(relPath));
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
 * One listed entry as the panel shows it.
 *
 * A missing entry is the normal case — most projects have only some of these — so it is
 * reported as `exists: false`, not as a problem. A directory still carries a count when it
 * is absent, because the row has to paint a number either way.
 */
async function describeEntry(
	root: string,
	relPath: string,
	protectedEntry: boolean,
	problems: string[],
): Promise<ProjectFileView> {
	const directory = isDirectoryPath(relPath);
	const absolutePath = join(root, relPath);
	const base = { name: basename(relPath), path: relPath, absolutePath, protected: protectedEntry };

	const info = await stat(absolutePath).catch((error: unknown) => {
		if (errorCode(error) !== "ENOENT") problems.push(`cannot read ${relPath}: ${errorMessage(error)}`);
		return null;
	});
	if (info === null) return directory ? { ...base, exists: false, entries: 0 } : { ...base, exists: false };

	if (directory) {
		if (!info.isDirectory()) {
			problems.push(`${relPath} is not a directory, so pi finds no resources in it`);
			return { ...base, exists: true };
		}
		const entries = await readdir(absolutePath).catch((error: unknown) => {
			problems.push(`cannot list ${relPath}: ${errorMessage(error)}`);
			return [];
		});
		return { ...base, exists: true, entries: entries.length };
	}

	if (!info.isFile()) {
		problems.push(`${relPath} is not a regular file, so pi cannot load it`);
		return { ...base, exists: true };
	}
	return { ...base, exists: true, bytes: info.size, updatedAt: info.mtime.toISOString() };
}

/**
 * The project's own pi configuration.
 *
 * Everything under `.pi/` is protected: pi skips those resources until the project is
 * trusted. The two `AGENTS` files are context rather than configuration, and pi reads them
 * whichever way the trust decision went, so they are listed as unprotected.
 */
export async function readProjectFiles(cwd: string): Promise<{ files: ProjectFileView[]; problems: string[] }> {
	const root = resolve(cwd);
	const problems: string[] = [];
	const files: ProjectFileView[] = [];
	for (const relPath of PROJECT_PATHS) {
		files.push(await describeEntry(root, relPath, relPath.startsWith(`${PI_DIR}/`), problems));
	}
	return { files, problems };
}

/**
 * The agent directory's prompt files and resource directories, which pi loads in every
 * project. `auth.json` sits in the same directory and is deliberately absent: credentials
 * are not part of an inventory the browser may ask for.
 */
export async function readAgentFiles(agentDir: string): Promise<{ agentFiles: ProjectFileView[]; problems: string[] }> {
	const root = resolve(agentDir);
	const problems: string[] = [];
	const agentFiles: ProjectFileView[] = [];
	for (const relPath of AGENT_PATHS) {
		agentFiles.push(await describeEntry(root, relPath, false, problems));
	}
	return { agentFiles, problems };
}

/**
 * `trust.json` as resolved directory → decision, or `null` when the file cannot be used.
 *
 * The keys are compared in their resolved form: pi canonicalizes paths before matching
 * them, and a hand-edited file may hold a relative key or a trailing separator.
 *
 * A null value is pi's "inherit from the parent folder" marker — it writes exactly that for
 * a child directory when the user picks "Trust parent folder" — so it is dropped here and
 * the walk in `readTrust` continues upward, which is what pi's own reader does.
 */
async function readTrustDecisions(trustFile: string, problems: string[]): Promise<Map<string, boolean> | null> {
	let text: string;
	try {
		text = await readFile(trustFile, "utf8");
	} catch (error) {
		// No file yet is the normal state: no decision was ever saved.
		if (errorCode(error) === "ENOENT") return new Map();
		problems.push(`cannot read ${TRUST_FILE}: ${errorMessage(error)}`);
		return null;
	}

	let parsed: unknown;
	try {
		parsed = JSON.parse(stripBom(text));
	} catch (error) {
		problems.push(`${TRUST_FILE} is not JSON: ${describeJsonError(text, error)}`);
		return null;
	}
	if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
		problems.push(`${TRUST_FILE} must hold a JSON object mapping directory to true, false, or null`);
		return null;
	}

	const decisions = new Map<string, boolean>();
	for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
		if (value === null) continue;
		if (value !== true && value !== false) {
			problems.push(`${TRUST_FILE} has ${JSON.stringify(key)}: ${JSON.stringify(value)}, expected true, false, or null`);
			return null;
		}
		decisions.set(resolve(key), value);
	}
	return decisions;
}

/**
 * What pi will decide about `cwd`: the closest saved decision for it or for a parent.
 *
 * A directory without its own decision inherits its parent's, so the walk goes upward until
 * a `true` or `false` is found; reaching the filesystem root without one means pi has
 * nothing saved and would ask.
 */
export async function readTrust(
	agentDir: string,
	cwd: string,
): Promise<{ trust: ProjectTrust; trustFile: string; problems: string[] }> {
	const trustFile = join(resolve(agentDir), TRUST_FILE);
	const problems: string[] = [];
	const decisions = await readTrustDecisions(trustFile, problems);
	if (decisions === null) return { trust: "undecided", trustFile, problems };

	for (let dir = resolve(cwd); ; ) {
		const decision = decisions.get(dir);
		if (decision !== undefined) return { trust: decision ? "trusted" : "declined", trustFile, problems };
		const parent = dirname(dir);
		if (parent === dir) break;
		dir = parent;
	}
	return { trust: "undecided", trustFile, problems };
}

/**
 * The text of one project configuration file, for the panel's read-only viewer.
 *
 * Only the paths `readProjectFiles` lists are readable, and only while they stay inside the
 * project: the browser names the file, so a `..` segment, an absolute path, or a symlink
 * pointing elsewhere is refused rather than read. `agentDir` is not used here — agent files
 * are listed, not opened, so no request can reach the credentials beside them.
 */
export async function readProjectText(
	_agentDir: string,
	cwd: string,
	relPath: string,
): Promise<{ path: string; text: string; bytes: number }> {
	if (relPath.split(/[\\/]/).includes("..")) {
		throw HttpError.refused(`refusing to read a path that climbs out of the project: ${relPath}`);
	}
	const root = resolve(cwd);
	const target = resolve(root, relPath);
	if (target !== root && !target.startsWith(root + sep)) {
		throw HttpError.refused(`refusing to read a file outside the project: ${relPath}`);
	}
	if (!(PROJECT_PATHS as readonly string[]).includes(relPath)) {
		throw HttpError.refused(`refusing to read a file that is not part of the project's pi configuration: ${relPath}`);
	}

	const info = await stat(target).catch(() => null);
	if (info === null || !info.isFile()) throw HttpError.notFound(`no such file: ${relPath}`);

	// A symlink inside the project can still point outside it, and `resolve` stops at the
	// link, so the real path has to be checked once the target is known to exist.
	const [realRoot, realTarget] = await Promise.all([realpath(root), realpath(target)]);
	if (realTarget !== realRoot && !realTarget.startsWith(realRoot + sep)) {
		throw HttpError.refused(`refusing to read a file outside the project: ${relPath}`);
	}

	if (info.size > MAX_TEXT_BYTES) {
		throw HttpError.tooLarge(`${relPath} is larger than ${MAX_TEXT_BYTES / 1024} KB and was not read`);
	}
	const buffer = await readFile(target);
	return { path: target, text: stripBom(buffer.toString("utf8")), bytes: buffer.byteLength };
}
