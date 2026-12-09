/**
 * The directory listing behind 添加项目.
 *
 * The dialog browses instead of asking for a typed path, so the bridge — the only side that
 * knows what its own filesystem looks like — answers with names it joined itself. Every path
 * here is absolute and built with this host's separator: a `C:\Projects` row that travelled
 * to the browser as a string and came back joined with `/` would name a different place.
 *
 * A directory the bridge cannot read is a line in `problems`, not a failed request: the
 * operator still needs the rest of the listing to pick from.
 */

import { existsSync } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { posix, win32 } from "node:path";
import type { PlatformPath } from "node:path";
import type { FsEntry, FsListing } from "../../shared/types.ts";
import { HttpError } from "../http/http-error.ts";

/** Past this many subdirectories the filter is a better tool than scrolling. */
const MAX_ENTRIES = 2000;

const DRIVE_LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");

function errorCode(error: unknown): string | undefined {
	return typeof error === "object" && error !== null && "code" in error ? String(error.code) : undefined;
}

function errorMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

/** Case-insensitive name order, which is the order a person reads a file browser in. */
function compareNames(left: string, right: string): number {
	return left.localeCompare(right, undefined, { sensitivity: "base" });
}

/**
 * `raw` as an absolute path, with a leading `~` standing for the home directory.
 *
 * A relative path is refused rather than resolved: it would mean whatever directory the
 * bridge happened to be started in, and the operator would add the wrong project.
 */
function absoluteTarget(raw: string, home: string, paths: PlatformPath): string {
	let expanded = raw;
	if (raw === "~" || raw === "~\\") {
		expanded = home;
	} else if (raw.startsWith("~/") || raw.startsWith("~\\")) {
		// Joined here, so the browser never has to know which separator this host uses.
		expanded = paths.join(home, raw.slice(2));
	}
	if (!paths.isAbsolute(expanded)) throw HttpError.badRequest("path must be absolute");
	return paths.resolve(expanded);
}

/**
 * The directories whose children are mounts worth offering.
 *
 * Fedora and Ubuntu mount a user's removable media under a per-user directory, servers use
 * `/mnt`, and macOS uses `/Volumes`; the ones that do not exist cost one probe each.
 */
function posixMountParents(home: string): string[] {
	const user = posix.basename(home);
	const parents: string[] = [];
	// A home that is its own root has no account name to build a media path from.
	if (user !== "") parents.push(posix.join("/media", user), posix.join("/run/media", user));
	parents.push("/mnt", "/Volumes");
	return parents;
}

/** The starting points the picker offers: home, the root and its mounts, or one chip per drive. */
async function listingRoots(
	platform: NodeJS.Platform,
	home: string,
	exists: (candidate: string) => boolean,
	problems: string[],
): Promise<{ label: string; path: string }[]> {
	const roots: { label: string; path: string }[] = [];
	const seen = new Set<string>();
	const add = (label: string, path: string): void => {
		if (seen.has(path)) return;
		seen.add(path);
		roots.push({ label, path });
	};

	// Home first, because it is where a project almost always is.
	add("~", home);

	if (platform === "win32") {
		for (const letter of DRIVE_LETTERS) {
			const drive = `${letter}:\\`;
			if (exists(drive)) add(drive, drive);
		}
		return roots;
	}

	add("/", "/");

	const mounts: { label: string; path: string }[] = [];
	for (const parent of posixMountParents(home)) {
		if (!exists(parent)) continue;
		const names = await readdir(parent).catch((error: unknown) => {
			// Another user's media directory may exist yet be unreadable; the mounts are then
			// simply not offered, which is worth a line but not a failed request.
			if (errorCode(error) !== "ENOENT") problems.push(`cannot list ${parent}: ${errorMessage(error)}`);
			return [];
		});
		for (const name of names) {
			const mount = posix.join(parent, name);
			if (!exists(mount)) continue;
			const info = await stat(mount).catch((error: unknown) => {
				if (errorCode(error) !== "ENOENT") problems.push(`${mount}: ${errorMessage(error)}`);
				return null;
			});
			if (info !== null && info.isDirectory()) mounts.push({ label: name, path: mount });
		}
	}

	// The mount's own name is its label, and a stable order keeps the chips from jumping
	// between two requests.
	mounts.sort((left, right) => compareNames(left.label, right.label) || compareNames(left.path, right.path));
	for (const mount of mounts) add(mount.label, mount.path);
	return roots;
}

/**
 * The subdirectories of `dir`, and the ones that could not be described.
 *
 * Files are left out entirely — a project is a directory — and no entry is opened past its
 * `stat`, so a large listing never reads a byte of content.
 */
async function subdirectories(
	dir: string,
	paths: PlatformPath,
	problems: string[],
): Promise<{ entries: FsEntry[]; truncated: boolean }> {
	const names = await readdir(dir).catch((error: unknown) => {
		if (errorCode(error) === "ENOENT") throw HttpError.notFound(`no such directory: ${dir}`);
		// The request is right, the permission is not.
		throw HttpError.refused(`cannot read ${dir}: ${errorMessage(error)}`);
	});

	const entries: FsEntry[] = [];
	let truncated = false;
	// Sorted before the `stat` calls so the cap cuts the same names on every host.
	for (const name of [...names].sort(compareNames)) {
		const candidate = paths.join(dir, name);
		const info = await stat(candidate).catch((error: unknown) => {
			// One entry that vanished or cannot be described must not cost the whole listing.
			problems.push(`${name}: ${errorMessage(error)}`);
			return null;
		});
		if (info === null || !info.isDirectory()) continue;
		if (entries.length === MAX_ENTRIES) {
			truncated = true;
			break;
		}
		entries.push({ name, path: candidate, hidden: name.startsWith(".") });
	}
	return { entries, truncated };
}

/**
 * One directory of the bridge host's filesystem, as the project picker shows it.
 *
 * `platform` and `exists` are injectable so the Windows branch can be exercised on a Linux
 * host: the path flavour follows the platform rather than the process, and every existence
 * probe goes through `exists`, so no real drive letter is touched.
 */
export async function browseDirectory(
	path: string | null,
	options?: { home?: string; platform?: NodeJS.Platform; exists?: (candidate: string) => boolean },
): Promise<FsListing> {
	const { home: configuredHome, platform = process.platform, exists = existsSync } = options ?? {};
	const paths = platform === "win32" ? win32 : posix;
	const home = paths.normalize(configuredHome ?? homedir());

	const requested = path ?? "";
	const dir = requested.trim() === "" ? home : absoluteTarget(requested, home, paths);

	const info = await stat(dir).catch((error: unknown) => {
		// Only a path that is not there is a 404; anything else is a permission or I/O answer.
		if (errorCode(error) === "ENOENT" || errorCode(error) === "ENOTDIR") return null;
		throw HttpError.refused(`cannot read ${dir}: ${errorMessage(error)}`);
	});
	if (info === null) throw HttpError.notFound(`no such directory: ${dir}`);
	if (!info.isDirectory()) throw HttpError.badRequest(`${dir} is a file, not a directory`);

	const problems: string[] = [];
	const { entries, truncated } = await subdirectories(dir, paths, problems);

	// A root has no parent to go up to: on Windows `dirname` of a drive returns the drive,
	// which is the same answer as the parser's root.
	const up = paths.dirname(dir);
	const atRoot = up === dir || (platform === "win32" && paths.parse(dir).root === dir);

	return {
		path: dir,
		parent: atRoot ? null : up,
		separator: paths.sep,
		home,
		roots: await listingRoots(platform, home, exists, problems),
		entries,
		truncated,
		problems,
	};
}
