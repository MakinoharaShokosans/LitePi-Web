/**
 * Where a static request lands.
 *
 * The arithmetic was inside the request handler and had no test, which is how `/%zz` shipped
 * as a 500: `decodeURIComponent` threw and the handler's own catch turned a typo into a server
 * error. These cases pin the two answers that matter — a path that cannot name a file, and a
 * path that names something which is not one.
 */

import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { cacheControl, staticPaths } from "../../server/http/static.ts";

const WEB_ROOT = join("/srv", "litepi", "web");

describe("a static path", () => {
	it("names the file and the shell every deep link falls back to", () => {
		expect(staticPaths("/assets/app.js", WEB_ROOT)).toEqual({
			candidate: join(WEB_ROOT, "assets/app.js"),
			fallback: join(WEB_ROOT, "index.html"),
		});
	});

	it("names the shell itself for the root", () => {
		expect(staticPaths("/", WEB_ROOT)?.candidate).toBe(WEB_ROOT);
	});

	it("refuses an escape a browser could not have meant", () => {
		// The case that shipped as a 500: a decoder that throws must not become a server error.
		expect(staticPaths("/%zz", WEB_ROOT)).toBeNull();
		expect(staticPaths("/%", WEB_ROOT)).toBeNull();
	});

	it("refuses a path that points above the root, encoded or not", () => {
		expect(staticPaths("/../etc/passwd", WEB_ROOT)).toBeNull();
		expect(staticPaths("/%2e%2e/etc/passwd", WEB_ROOT)).toBeNull();
		expect(staticPaths("/assets/../../etc/passwd", WEB_ROOT)).toBeNull();
		// A backslash is a separator on one of the two platforms this serves.
		expect(staticPaths("/..\\etc\\passwd", WEB_ROOT)).toBeNull();
	});

	it("refuses a name that merely starts with two dots, because the cheap rule is the safe one", () => {
		// Nothing the console ships is named `..something`, and a prefix check cannot be talked
		// into an escape by a separator the host happens to use. The refusal is the whole point.
		expect(staticPaths("/..well", WEB_ROOT)).toBeNull();
	});

	it("accepts a sibling directory whose name begins with the root's", () => {
		// `join` cannot leave the root once `..` is refused; this pins that the check agrees.
		expect(staticPaths("/index.html", "/srv/litepi/we")).toEqual({
			candidate: join("/srv/litepi/we", "index.html"),
			fallback: join("/srv/litepi/we", "index.html"),
		});
	});
});

describe("the cache header", () => {
	it("lets a browser keep a file it asked for by name", () => {
		expect(cacheControl(join(WEB_ROOT, "assets/app.js"), join(WEB_ROOT, "assets/app.js"))).toBe("public, max-age=3600");
	});

	it("never lets it keep the shell it fell back to", () => {
		const shell = join(WEB_ROOT, "index.html");
		expect(cacheControl(shell, join(WEB_ROOT, "deep/link"))).toBe("no-store");
	});
});
