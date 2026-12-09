/**
 * The README says its engineering numbers are checks, not claims. This is the check.
 *
 * A number written by hand drifts the moment the thing it counts changes: the README was
 * advertising 657 tests across 46 files when there were 857 across 64, and 482 lines when the
 * longest source file was 497. Nobody reads a README to be told the wrong thing, and a wrong
 * number in the section that promises checks is worse than no number at all.
 *
 * So the two numbers that can be recomputed are recomputed here, with the same rules the scripts
 * use: every `*.test.ts` under `test/`, and the longest `.ts`/`.tsx` under `server`, `shared` and
 * `web/src` counted the way `scripts/check-boundaries.mjs` counts lines. The test *count* is not
 * checked — a suite cannot count itself — so the README states files, not tests.
 */

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(import.meta.dirname, "..", "..");

const readme = (): string => readFileSync(join(root, "README.md"), "utf8");

/** Every source file the size budget applies to, as the boundary script walks them. */
function sourceFiles(dir: string, found: string[] = []): string[] {
	for (const name of readdirSync(dir)) {
		const path = join(dir, name);
		if (statSync(path).isDirectory()) {
			sourceFiles(path, found);
			continue;
		}
		if (path.endsWith(".ts") || path.endsWith(".tsx")) found.push(path);
	}
	return found;
}

/** The number in the README, or a failure that says which sentence went missing. */
function claimed(pattern: RegExp): number {
	const match = pattern.exec(readme());
	expect(match, `the README no longer states this: ${pattern}`).not.toBeNull();
	return Number(match?.[1]);
}

describe("the numbers the README calls checks", () => {
	it("states the number of test files that exist", () => {
		const files = sourceFiles(join(root, "test")).filter((name) => name.endsWith(".test.ts")).length;

		expect(claimed(/(\d+) test files/)).toBe(files);
	});

	it("states the length of the longest source file", () => {
		const longest = ["server", "shared", "web/src"]
			.flatMap((dir) => sourceFiles(join(root, dir)))
			.reduce((most, path) => Math.max(most, readFileSync(path, "utf8").split("\n").length), 0);

		expect(claimed(/Maximum file length (\d+) lines/)).toBe(longest);
	});

	it("keeps the file budget under the number the script refuses", () => {
		// The two numbers have to be read together: a README that states a maximum above the
		// refusal point would be advertising a file the check rejects.
		expect(claimed(/Maximum file length (\d+) lines/)).toBeLessThan(500);
	});
});
