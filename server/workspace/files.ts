/**
 * Bounded recursive file listing for the composer's `@` completion.
 *
 * The list is what a picker needs, not a filesystem index: heavy build and VCS
 * directories are skipped, the walk stops at MAX_FILES, and each directory is
 * cached briefly so typing `@` does not re-walk a large tree on every keystroke.
 */

import { open, readFile, readdir, realpath, stat } from "node:fs/promises";
import { join, relative, resolve, sep } from "node:path";
import type { FileEntry } from "../../shared/types.ts";
import { HttpError } from "../http/http-error.ts";

const SKIPPED_DIRS = new Set([
	"node_modules",
	"dist",
	"build",
	"target",
	"vendor",
	"coverage",
	"__pycache__",
	".venv",
]);
const MAX_FILES = 4000;
const MAX_DEPTH = 8;
const CACHE_TTL_MS = 5_000;
const CACHE_DIRS = 4;
/** A file inlined into a prompt: large enough for source, small enough to keep a prompt sane. */
const MAX_INLINE_BYTES = 200 * 1024;
const MAX_INLINE_IMAGE_BYTES = 4 * 1024 * 1024;

/** A file the bridge read on the console's behalf, ready to become prompt content. */
export type InlinedFile =
	| { kind: "text"; path: string; text: string }
	| { kind: "image"; path: string; image: { data: string; mimeType: string } };

interface CachedListing {
	at: number;
	files: FileEntry[];
	truncated: boolean;
}

const cache = new Map<string, CachedListing>();

/** Files and directories under `cwd`, depth-first and deduplicated by a short cache. */
export async function listFiles(cwd: string): Promise<{ files: FileEntry[]; truncated: boolean }> {
	const cached = cache.get(cwd);
	if (cached !== undefined && Date.now() - cached.at < CACHE_TTL_MS) {
		return { files: cached.files, truncated: cached.truncated };
	}

	const files: FileEntry[] = [];
	const pending: Array<{ dir: string; depth: number }> = [{ dir: cwd, depth: 0 }];
	let truncated = false;

	while (pending.length > 0 && !truncated) {
		const next = pending.pop();
		if (next === undefined) break;
		const entries = await readdir(next.dir, { withFileTypes: true }).catch(() => []);
		for (const entry of entries) {
			if (entry.name.startsWith(".")) continue;
			const absolute = join(next.dir, entry.name);
			const path = relative(cwd, absolute).split(sep).join("/");
			if (entry.isDirectory()) {
				if (SKIPPED_DIRS.has(entry.name)) continue;
				files.push({ path, isDir: true });
				if (next.depth + 1 < MAX_DEPTH) pending.push({ dir: absolute, depth: next.depth + 1 });
			} else if (entry.isFile()) {
				files.push({ path, isDir: false });
			}
			if (files.length >= MAX_FILES) {
				truncated = true;
				break;
			}
		}
	}

	files.sort((left, right) => left.path.localeCompare(right.path));
	if (cache.size >= CACHE_DIRS) {
		const oldest = cache.keys().next();
		if (!oldest.done) cache.delete(oldest.value);
	}
	cache.set(cwd, { at: Date.now(), files, truncated });
	return { files, truncated };
}

/**
 * Reads a workspace file so the bridge can inline it into a prompt.
 *
 * The path comes from the browser, so it is confined to the workspace: a `..`
 * escape or a symlink pointing outside is refused instead of read.
 */
export async function inlineFile(cwd: string, path: string): Promise<InlinedFile> {
	const root = resolve(cwd);
	const target = resolve(root, path);
	if (target !== root && !target.startsWith(root + sep)) {
		throw HttpError.refused(`refusing to read a file outside the workspace: ${path}`);
	}

	const info = await stat(target).catch(() => null);
	if (info === null) throw HttpError.notFound(`no such file: ${path}`);
	if (!info.isFile()) throw HttpError.badRequest(`not a file: ${path}`);

	// A link inside the workspace can point outside it, and `resolve` stops at the link: the
	// lexical check above allows a repo that carries `notes.md -> ~/.pi/agent/auth.json`, and
	// the file would be sent to the model as prompt text. Read the real paths once the target
	// is known to exist, exactly as the project-files reader does.
	const [realRoot, realTarget] = await Promise.all([realpath(root), realpath(target)]);
	if (realTarget !== realRoot && !realTarget.startsWith(realRoot + sep)) {
		throw HttpError.refused(`refusing to read a file outside the workspace: ${path}`);
	}

	// Sniff the kind from its first bytes and refuse on size before reading the body:
	// the caller picks the file, so a 2 GB attachment must cost 12 bytes, not 2 GB.
	const sniffed = await sniffMagic(target);
	if (sniffed !== null) {
		if (info.size > MAX_INLINE_IMAGE_BYTES) {
			throw HttpError.tooLarge(
				`${path} is larger than ${Math.round(MAX_INLINE_IMAGE_BYTES / 1024 / 1024)} MB and was not inlined`,
			);
		}
		const data = (await readFile(target)).toString("base64");
		return { kind: "image", path: target, image: { data, mimeType: sniffed } };
	}

	if (info.size > MAX_INLINE_BYTES) {
		throw HttpError.tooLarge(`${path} is larger than ${Math.round(MAX_INLINE_BYTES / 1024)} KB and was not inlined`);
	}
	const buffer = await readFile(target);
	if (buffer.includes(0)) throw HttpError.badRequest(`${path} looks binary and was not inlined`);
	return { kind: "text", path: target, text: buffer.toString("utf8") };
}

/** Bytes needed to recognise every format `mimeTypeOf` knows: WEBP needs offset 8-11. */
const MAGIC_BYTES = 12;

/**
 * Image sniffing by magic bytes rather than extension, so an image attached
 * through `@` reaches pi as an image and not as unreadable text.
 */
async function sniffMagic(path: string): Promise<string | null> {
	const handle = await open(path, "r");
	try {
		const head = Buffer.alloc(MAGIC_BYTES);
		const { bytesRead } = await handle.read(head, 0, MAGIC_BYTES, 0);
		return mimeTypeOf(head.subarray(0, bytesRead));
	} finally {
		await handle.close();
	}
}

/** The image type a file starts with, or `null` for anything else. */
function mimeTypeOf(head: Buffer): string | null {
	if (head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47) return "image/png";
	if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return "image/jpeg";
	if (head.subarray(0, 4).toString("latin1") === "GIF8") return "image/gif";
	if (head.subarray(0, 4).toString("latin1") === "RIFF" && head.subarray(8, 12).toString("latin1") === "WEBP") {
		return "image/webp";
	}
	return null;
}
