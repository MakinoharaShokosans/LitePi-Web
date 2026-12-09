/**
 * The 项目 pane's decisions in code: how the two inventories split, what a row's one meta
 * column says, and how the mark on a protected row is explained.
 *
 * The pane is read-only and nothing on it is reachable without a DOM, so the rules worth
 * pinning down are the ones that used to be wrong on screen: an absent file printed the same
 * dash in two columns, and 受保护 was a sentence on every row instead of one legend.
 */

import { describe, expect, it } from "vitest";
import type { ProjectConfigSnapshot, ProjectFileView } from "../../shared/types.ts";
import {
	describeProtection,
	emptyValue,
	fileMeta,
	groupFiles,
	sizeOf,
	whenOf,
} from "../../web/src/features/settings/panes/ProjectPane.tsx";

/** A row of the project table: `.pi/settings.json`, present and sized unless told otherwise. */
function file(overrides: Partial<ProjectFileView> = {}): ProjectFileView {
	return {
		name: "settings.json",
		path: ".pi/settings.json",
		absolutePath: "/work/.pi/settings.json",
		exists: true,
		bytes: 1024,
		updatedAt: "2024-05-06T07:08:00.000Z",
		protected: true,
		...overrides,
	};
}

function snapshot(overrides: Partial<ProjectConfigSnapshot> = {}): ProjectConfigSnapshot {
	return {
		cwd: "/work",
		trust: "trusted",
		trustFile: "/agent/trust.json",
		files: [],
		agentFiles: [],
		mcp: [],
		problems: [],
		...overrides,
	};
}

describe("emptyValue", () => {
	it("is the one dash every empty cell prints", () => {
		expect(emptyValue()).toBe("—");
	});

	it("is a single glyph, so it cannot be mistaken for a value with a space in it", () => {
		expect(emptyValue()).toHaveLength(1);
		expect(emptyValue().trim()).toBe(emptyValue());
	});
});

describe("groupFiles", () => {
	it("returns two empty inventories for a snapshot with nothing in it", () => {
		expect(groupFiles(snapshot())).toEqual({ project: [], agent: [] });
	});

	it("puts every file in exactly one inventory, in the order the bridge listed them", () => {
		const first = file({ path: ".pi/settings.json" });
		const second = file({ path: "AGENTS.md", protected: false });
		const prompt = file({ path: "prompts/review.md", protected: false });

		const grouped = groupFiles(snapshot({ files: [first, second], agentFiles: [prompt] }));

		expect(grouped.project.map((entry) => entry.path)).toEqual([".pi/settings.json", "AGENTS.md"]);
		expect(grouped.agent.map((entry) => entry.path)).toEqual(["prompts/review.md"]);
	});

	it("leaves the snapshot's own arrays untouched and unaliased", () => {
		const files = [file({ path: ".pi/mcp.json" })];
		const agentFiles = [file({ path: "prompts" })];
		const source = snapshot({ files, agentFiles });

		const grouped = groupFiles(source);

		expect(source.files).toBe(files);
		expect(source.agentFiles).toBe(agentFiles);
		expect(grouped.project).not.toBe(files);
		expect(grouped.agent).not.toBe(agentFiles);
		expect(grouped.project).toEqual(files);
	});
});

describe("sizeOf", () => {
	it("prints the dash for a file that is not there", () => {
		expect(sizeOf(file({ exists: false }))).toBe(emptyValue());
	});

	it("prints the dash for an absent directory rather than 0 项", () => {
		// The bridge counts a missing directory as zero entries; a row must not report a count
		// for something that is not on disk.
		expect(sizeOf(file({ path: ".pi/skills", exists: false, entries: 0, bytes: undefined }))).toBe(emptyValue());
	});

	it("counts a directory's entries instead of weighing it", () => {
		expect(sizeOf(file({ path: ".pi/skills", entries: 3, bytes: undefined }))).toBe("3 项");
	});

	it("says bytes under a kilobyte and kilobytes above it", () => {
		expect(sizeOf(file({ bytes: 512 }))).toBe("512 B");
		expect(sizeOf(file({ bytes: 1024 }))).toBe("1.0 KB");
		expect(sizeOf(file({ bytes: 1536 }))).toBe("1.5 KB");
	});

	it("prints the dash instead of inventing a number when pi did not size the file", () => {
		expect(sizeOf(file({ bytes: undefined, updatedAt: undefined }))).toBe(emptyValue());
	});
});

describe("whenOf", () => {
	it("is empty when the file has no mtime", () => {
		expect(whenOf(file({ updatedAt: undefined }))).toBe("");
	});

	it("is empty when the mtime cannot be parsed, instead of printing Invalid Date", () => {
		expect(whenOf(file({ updatedAt: "not a date" }))).toBe("");
	});

	it("prints one date-time in the console's shape", () => {
		expect(whenOf(file({ updatedAt: "2024-05-06T07:08:00.000Z" }))).toMatch(
			/^\d{1,4}\/\d{1,2}\/\d{1,2} \d{1,2}:\d{2}$/,
		);
	});
});

describe("fileMeta", () => {
	it("prints the dash once for a file that is not there", () => {
		// The old row had a size column and a date column, and both printed a dash.
		const meta = fileMeta(file({ exists: false, updatedAt: undefined }));
		expect(meta).toBe(emptyValue());
		expect(meta.split(emptyValue())).toHaveLength(2);
	});

	it("joins the size and the mtime into one cell", () => {
		const meta = fileMeta(file({ bytes: 1024, updatedAt: "2024-05-06T07:08:00.000Z" }));
		expect(meta.startsWith("1.0 KB · ")).toBe(true);
		expect(meta).toMatch(/· \d{1,4}\/\d{1,2}\/\d{1,2} \d{1,2}:\d{2}$/);
	});

	it("joins a directory's entry count with its mtime", () => {
		const meta = fileMeta(file({ path: ".pi/skills", entries: 3, bytes: undefined }));
		expect(meta.startsWith("3 项 · ")).toBe(true);
	});

	it("does not leave a trailing separator when only one part is known", () => {
		const meta = fileMeta(file({ bytes: 512, updatedAt: undefined }));
		expect(meta).toBe("512 B");
		expect(meta).not.toContain("·");
	});
});

describe("describeProtection", () => {
	it("says nothing when no row carries the mark", () => {
		expect(describeProtection([])).toBeNull();
		expect(describeProtection([file({ protected: false }), file({ path: "AGENTS.md", protected: false })])).toBeNull();
	});

	it("names 受保护 once and the trust gate that causes it", () => {
		const legend = describeProtection([file()]);
		expect(legend).toContain("受保护");
		expect(legend).toContain("信任");
		expect(legend?.split("受保护")).toHaveLength(2);
	});

	it("is one sentence per table however many rows carry the mark", () => {
		// Twelve protected rows used to print 受保护 twelve times; the legend must not grow.
		const one = describeProtection([file()]);
		const many = describeProtection([
			file({ path: ".pi/settings.json" }),
			file({ path: ".pi/mcp.json" }),
			file({ path: ".pi/skills", entries: 2, bytes: undefined }),
			file({ path: ".pi/extensions" }),
			file({ path: "AGENTS.md", protected: false }),
		]);
		expect(many).toBe(one);
		expect(many?.split("受保护")).toHaveLength(2);
	});

	it("explains the mark in words the row does not print again", () => {
		// The mark is a 1px rule, so the legend has to say where it is; it must not be the
		// word on the row itself.
		expect(describeProtection([file()])).toContain("左侧");
	});
});
