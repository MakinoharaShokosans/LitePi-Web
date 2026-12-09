/**
 * Where a static request lands.
 *
 * The arithmetic that decides this used to sit inside the request handler, where nothing could
 * call it: a malformed escape threw, a path that named nothing fell through to the shell, and
 * neither behaviour had a test because both lived eleven lines into a 481-line file. The two
 * paths are all the caller needs — the file the URL named, and the shell to fall back to when
 * that is not a file (a directory, a deep link, a typo).
 */

import { join, normalize } from "node:path";

export interface StaticPaths {
	/** The file the URL named, relative to the web root. May not exist, or be a directory. */
	candidate: string;
	/** The shell every deep link gets, so the console's own routes survive a reload. */
	fallback: string;
}

/**
 * The two paths a request may resolve to, or null for a URL that cannot name a file.
 *
 * null is the answer for an escape a browser could not have meant (`%zz`) and for one that
 * points above the web root (`..`, encoded or not): a 404 says the same thing without
 * pretending the path was understood.
 */
export function staticPaths(pathname: string, webRoot: string): StaticPaths | null {
	let decoded: string;
	try {
		decoded = decodeURIComponent(pathname);
	} catch {
		return null;
	}
	const relative = normalize(decoded.replace(/^([/\\])+/, ""));
	if (relative.startsWith("..")) return null;
	const candidate = join(webRoot, relative);
	// `join` cannot escape `webRoot` once `..` is refused, but the check is one line of proof.
	if (!candidate.startsWith(webRoot)) return null;
	return { candidate, fallback: join(webRoot, "index.html") };
}

/** A response's cache header: a hashed asset may be kept, the shell must be re-read. */
export function cacheControl(file: string, named: string): string {
	return file === named ? "public, max-age=3600" : "no-store";
}
