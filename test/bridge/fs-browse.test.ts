/**
 * The listing 添加项目 browses: which path it lands on, what one listing holds, how it
 * refuses what it cannot show, and the Windows branch driven from a Linux host.
 */

import { chmod, mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import type { Stats } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, posix } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { browseDirectory } from "../../server/workspace/fs-browse.ts";

/**
 * This machine's disk is a Linux disk, so the Windows tests answer `stat` and `readdir` from
 * a small tree for Windows-shaped paths (a drive letter or a backslash in them) and let
 * every other path — which is every path the POSIX tests use — reach the real filesystem.
 */
const windowsTree = vi.hoisted(() => new Map<string, { directory: boolean; children: string[] }>());

vi.mock("node:fs/promises", async (importOriginal) => {
	const actual = await importOriginal<typeof import("node:fs/promises")>();
	const isWindowsPath = (candidate: unknown): candidate is string =>
		typeof candidate === "string" && candidate.includes("\\");
	const missing = (operation: string, target: string): NodeJS.ErrnoException =>
		Object.assign(new Error(`ENOENT: no such file or directory, ${operation} '${target}'`), { code: "ENOENT" });

	return {
		...actual,
		readdir: (async (target: string, ...rest: unknown[]) => {
			if (!isWindowsPath(target)) return (actual.readdir as (...args: unknown[]) => unknown)(target, ...rest);
			const node = windowsTree.get(target);
			if (node === undefined) throw missing("scandir", target);
			return [...node.children];
		}) as typeof actual.readdir,
		stat: (async (target: string, ...rest: unknown[]) => {
			if (!isWindowsPath(target)) return (actual.stat as (...args: unknown[]) => unknown)(target, ...rest);
			const node = windowsTree.get(target);
			if (node === undefined) throw missing("stat", target);
			return { isDirectory: () => node.directory, isFile: () => !node.directory } as Stats;
		}) as typeof actual.stat,
	};
});

let root: string;
let home: string;

beforeEach(async () => {
	root = await mkdtemp(join(tmpdir(), "litepi-fs-"));
	home = join(root, "home");
	await mkdir(home, { recursive: true });
	windowsTree.clear();
});

afterEach(async () => {
	await rm(root, { recursive: true, force: true });
});

/** The injectable existence probe, answering true for exactly the given candidates. */
function existsOf(...candidates: string[]): (candidate: string) => boolean {
	const known = new Set(candidates);
	return (candidate) => known.has(candidate);
}

/** A directory full of subdirectories named `name(i)`, for the entry cap. */
async function makeDirectories(dir: string, count: number, name: (index: number) => string): Promise<void> {
	await mkdir(dir, { recursive: true });
	for (let start = 0; start < count; start += 200) {
		const batch: Promise<void>[] = [];
		for (let index = start; index < Math.min(start + 200, count); index += 1) {
			batch.push(mkdir(join(dir, name(index))));
		}
		await Promise.all(batch);
	}
}

describe("browseDirectory on POSIX", () => {
	it("lists the home directory when no path is asked for", async () => {
		await mkdir(join(home, "project"));
		await writeFile(join(home, "notes.txt"), "not a project");

		const listing = await browseDirectory(null, { home });

		expect(listing).toMatchObject({
			path: home,
			parent: dirname(home),
			separator: "/",
			home,
			truncated: false,
		});
		expect(listing.entries).toEqual([{ name: "project", path: join(home, "project"), hidden: false }]);
		expect(listing.problems).toEqual([]);
	});

	it("treats an empty path as home and expands ~ and ~/… to it", async () => {
		await mkdir(join(home, "project"));

		expect((await browseDirectory("", { home })).path).toBe(home);
		expect((await browseDirectory("   ", { home })).path).toBe(home);
		expect((await browseDirectory("~", { home })).path).toBe(home);
		expect((await browseDirectory("~/project", { home })).path).toBe(join(home, "project"));
		// The chip carries `~`; a browser on Windows sends the same thing with its separator.
		expect((await browseDirectory("~\\project", { home })).path).toBe(join(home, "project"));
	});

	it("refuses a relative path instead of resolving it against the bridge's own directory", async () => {
		await expect(browseDirectory("project", { home })).rejects.toMatchObject({
			status: 400,
			message: "path must be absolute",
		});
	});

	it("reports a directory that does not exist as not found", async () => {
		await expect(browseDirectory(join(home, "gone"), { home })).rejects.toMatchObject({
			status: 404,
			message: expect.stringContaining("no such directory"),
		});
	});

	it("reports a file where a directory was asked for", async () => {
		const file = join(home, "notes.txt");
		await writeFile(file, "not a project");

		await expect(browseDirectory(file, { home })).rejects.toMatchObject({
			status: 400,
			message: `${file} is a file, not a directory`,
		});
	});

	it("lists only directories and flags the hidden ones", async () => {
		for (const name of ["src", ".git", ".config"]) await mkdir(join(home, name));
		await writeFile(join(home, "readme.md"), "# readme");
		await writeFile(join(home, "src", "main.ts"), "export {};");

		const listing = await browseDirectory(home, { home });

		expect(listing.entries).toEqual([
			{ name: ".config", path: join(home, ".config"), hidden: true },
			{ name: ".git", path: join(home, ".git"), hidden: true },
			{ name: "src", path: join(home, "src"), hidden: false },
		]);
		expect(listing.truncated).toBe(false);
	});

	it("orders entries case-insensitively", async () => {
		for (const name of ["Banana", "apricot", "cherry"]) await mkdir(join(home, name));

		const listing = await browseDirectory(home, { home });

		// A byte order would put "Banana" first; a person reads "apricot" first.
		expect(listing.entries.map((entry) => entry.name)).toEqual(["apricot", "Banana", "cherry"]);
	});

	it("caps the listing at 2000 entries and says it truncated", async () => {
		const many = join(home, "many");
		await makeDirectories(many, 2001, (index) => `d${String(index).padStart(4, "0")}`);

		const listing = await browseDirectory(many, { home });

		expect(listing.entries).toHaveLength(2000);
		expect(listing.truncated).toBe(true);
		expect(listing.entries[0]).toEqual({ name: "d0000", path: join(many, "d0000"), hidden: false });
		// The cap keeps the first 2000 names in listing order, so the 2001st is the one cut.
		expect(listing.entries.at(-1)?.name).toBe("d1999");
	});

	it("reports an entry that cannot be described in problems and still lists the rest", async () => {
		const good = join(home, "good");
		await mkdir(good);
		// A symlink whose target is gone fails `stat` for every user, root included.
		await symlink(join(home, "gone"), join(home, "broken"));

		const listing = await browseDirectory(home, { home });

		expect(listing.entries).toEqual([{ name: "good", path: good, hidden: false }]);
		expect(listing.problems).toHaveLength(1);
		expect(listing.problems[0]).toMatch(/^broken: /);
	});

	it("lists an unreadable subdirectory without opening it", async () => {
		const locked = join(home, "locked");
		await mkdir(locked);
		await chmod(locked, 0o000);

		const listing = await browseDirectory(home, { home });

		// The listing only stats a subdirectory; what it cannot look inside is a problem for
		// the request that opens it, not for the one that offers it.
		expect(listing.entries).toEqual([{ name: "locked", path: locked, hidden: false }]);
		expect(listing.problems).toEqual([]);

		await chmod(locked, 0o755);
	});

	it("walks the parent chain up to a root with no parent", async () => {
		const deep = join(root, "a", "b", "c");
		await mkdir(deep, { recursive: true });

		const visited: string[] = [];
		let at: string | null = deep;
		while (at !== null) {
			const listing = await browseDirectory(at, { home });
			expect(listing.path).toBe(at);
			visited.push(at);
			at = listing.parent;
		}

		expect(visited.at(-1)).toBe("/");
		for (let index = 1; index < visited.length; index += 1) {
			expect(visited[index]).toBe(dirname(visited[index - 1]));
		}
		expect(await browseDirectory("/", { home })).toMatchObject({ path: "/", parent: null });
	});

	it("offers home first, then the root and the mounts this machine happens to have", async () => {
		const listing = await browseDirectory(home, { home });

		expect(listing.roots[0]).toEqual({ label: "~", path: home });
		expect(listing.roots[1]).toEqual({ label: "/", path: "/" });
		// Which mounts exist is this machine's business; that each chip is a mount is not.
		for (const mount of listing.roots.slice(2)) expect(mount.label).toBe(basename(mount.path));
		const paths = listing.roots.map((entry) => entry.path);
		expect(new Set(paths).size).toBe(paths.length);
		for (const entry of listing.roots) expect(posix.isAbsolute(entry.path)).toBe(true);
	});
});

describe("browseDirectory on Windows", () => {
	it("returns Windows separators, the home chip and one chip per existing drive", async () => {
		windowsTree.set("C:\\Users\\dev", { directory: true, children: [] });

		const listing = await browseDirectory(null, {
			home: "C:\\Users\\dev",
			platform: "win32",
			exists: existsOf("C:\\", "D:\\"),
		});

		expect(listing).toMatchObject({
			path: "C:\\Users\\dev",
			parent: "C:\\Users",
			separator: "\\",
			home: "C:\\Users\\dev",
			entries: [],
			truncated: false,
			problems: [],
		});
		expect(listing.roots).toEqual([
			{ label: "~", path: "C:\\Users\\dev" },
			{ label: "C:\\", path: "C:\\" },
			{ label: "D:\\", path: "D:\\" },
		]);
		expect(listing.roots.map((entry) => entry.path)).not.toContain("/");
	});

	it("treats a drive as a root with no parent and joins its children with backslashes", async () => {
		windowsTree.set("C:\\", { directory: true, children: ["Users", "Windows", ".keep"] });
		for (const name of ["Users", "Windows", ".keep"]) {
			windowsTree.set(`C:\\${name}`, { directory: true, children: [] });
		}

		const listing = await browseDirectory("C:\\", {
			home: "C:\\Users\\dev",
			platform: "win32",
			exists: () => false,
		});

		expect(listing.path).toBe("C:\\");
		expect(listing.parent).toBeNull();
		expect(listing.entries.map((entry) => entry.path)).toEqual(["C:\\.keep", "C:\\Users", "C:\\Windows"]);
		expect(listing.entries.find((entry) => entry.name === ".keep")?.hidden).toBe(true);
		expect(listing.entries.find((entry) => entry.name === "Users")?.hidden).toBe(false);
	});

	it("lists a Windows directory with joined paths in case-insensitive order", async () => {
		windowsTree.set("C:\\Users", { directory: true, children: ["dev", "Public", "apps", "Default User"] });
		for (const name of ["dev", "Public", "apps", "Default User"]) {
			windowsTree.set(`C:\\Users\\${name}`, { directory: true, children: [] });
		}

		const listing = await browseDirectory("C:\\Users", {
			home: "C:\\Users\\dev",
			platform: "win32",
			exists: () => false,
		});

		expect(listing).toMatchObject({ path: "C:\\Users", parent: "C:\\", separator: "\\" });
		expect(listing.entries).toEqual([
			{ name: "apps", path: "C:\\Users\\apps", hidden: false },
			{ name: "Default User", path: "C:\\Users\\Default User", hidden: false },
			{ name: "dev", path: "C:\\Users\\dev", hidden: false },
			{ name: "Public", path: "C:\\Users\\Public", hidden: false },
		]);
	});

	it("refuses a relative Windows path and reports a drive that is not there", async () => {
		const options = { home: "C:\\Users\\dev", platform: "win32" as NodeJS.Platform };

		await expect(browseDirectory("Users", options)).rejects.toMatchObject({
			status: 400,
			message: "path must be absolute",
		});
		await expect(browseDirectory("Z:\\", { ...options, exists: () => false })).rejects.toMatchObject({
			status: 404,
			message: expect.stringContaining("no such directory"),
		});
	});
});
