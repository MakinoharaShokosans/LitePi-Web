/**
 * Serving the built UI: a path resolves to a file, the file streams back with its type and its
 * cache policy.
 *
 * `static.ts` decides *which* file a path means (hashed asset, `index.html` fallback); this
 * decides how it goes out. They were one file and a half before — the MIME table and the
 * streaming lived inline in `main.ts`, next to the route table and the process bootstrap.
 */

import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import type { ServerResponse } from "node:http";
import { extname } from "node:path";
import { cacheControl, staticPaths } from "./static.ts";

const MIME_TYPES: Record<string, string> = {
	".html": "text/html; charset=utf-8",
	".js": "text/javascript; charset=utf-8",
	".css": "text/css; charset=utf-8",
	".json": "application/json; charset=utf-8",
	".svg": "image/svg+xml",
	".png": "image/png",
	".woff2": "font/woff2",
	".map": "application/json; charset=utf-8",
};

/**
 * Answers with a file when the path names one, and says `false` when it does not.
 *
 * `false` is not a 404 on its own: the caller decides what a missing UI means, and its answer
 * is a sentence about building the console rather than a bare status line.
 */
export async function serveStatic(webRoot: string, pathname: string, response: ServerResponse): Promise<boolean> {
	const paths = staticPaths(pathname, webRoot);
	if (paths === null) return false;

	const named = await stat(paths.candidate).catch(() => null);
	const file = named?.isFile() ? paths.candidate : paths.fallback;
	const info = await stat(file).catch(() => null);
	if (info === null || !info.isFile()) return false;

	response.writeHead(200, {
		"Content-Type": MIME_TYPES[extname(file)] ?? "application/octet-stream",
		"Cache-Control": cacheControl(file, paths.candidate),
	});
	// The file can go away between the `stat` above and the open (a build replaces `dist`), and
	// `pipe` does not forward the source's error: unhandled, it takes the bridge down with it.
	const stream = createReadStream(file);
	stream.on("error", () => response.destroy());
	stream.pipe(response);
	return true;
}
