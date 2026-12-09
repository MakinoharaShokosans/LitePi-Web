/**
 * How the directory picker narrows a listing it already has.
 *
 * The filter runs in the browser, over rows the bridge sent, so this helper is the whole
 * contract: case-insensitive substring on the name, the listing's own order kept, and a blank
 * query handed back untouched instead of copied. `hiddenCount` is what the 显示隐藏 toggle
 * counts, so it reads the same flag the rows dim on.
 */

import { describe, expect, it } from "vitest";
import type { FsEntry } from "../../shared/types.ts";
import { filterFsEntries, hiddenCount } from "../../web/src/features/sidebar/dialogs/DirectoryPicker.tsx";

function entry(name: string, hidden = false): FsEntry {
	return { name, path: `/home/dev/${name}`, hidden };
}

describe("filterFsEntries", () => {
	it("returns the input array itself for an empty query", () => {
		const entries = [entry("docs"), entry(".git", true)];
		expect(filterFsEntries(entries, "")).toBe(entries);
	});

	it("treats a whitespace-only query as no filter", () => {
		const entries = [entry("src"), entry("test")];
		expect(filterFsEntries(entries, "   ")).toBe(entries);
		expect(filterFsEntries(entries, "\t\n")).toBe(entries);
	});

	it("matches a substring anywhere in the name, case-insensitively", () => {
		const entries = [entry("Projects"), entry("my-project"), entry("unrelated")];
		expect(filterFsEntries(entries, "PROJ").map((item) => item.name)).toEqual(["Projects", "my-project"]);
		expect(filterFsEntries(entries, "ect").map((item) => item.name)).toEqual(["Projects", "my-project"]);
	});

	it("keeps the listing's own order instead of sorting the matches", () => {
		const entries = [entry("zeta-web"), entry("alpha-web"), entry("middle")];
		expect(filterFsEntries(entries, "web").map((item) => item.name)).toEqual(["zeta-web", "alpha-web"]);
	});

	it("returns an empty list when nothing matches", () => {
		expect(filterFsEntries([entry("docs"), entry("src")], "nope")).toEqual([]);
	});

	it("filters hidden entries like any other, and never mutates the input", () => {
		const entries = [entry(".config", true), entry("public"), entry(".cache", true)];
		const names = entries.map((item) => item.name);
		expect(filterFsEntries(entries, ".").map((item) => item.name)).toEqual([".config", ".cache"]);
		expect(entries.map((item) => item.name)).toEqual(names);
	});
});

describe("hiddenCount", () => {
	it("counts only the entries the bridge flagged as hidden", () => {
		expect(hiddenCount([entry("src"), entry(".git", true), entry(".pi", true)])).toBe(2);
	});

	it("is zero for an empty listing and for a listing with nothing hidden", () => {
		expect(hiddenCount([])).toBe(0);
		expect(hiddenCount([entry("docs"), entry("src")])).toBe(0);
	});
});
