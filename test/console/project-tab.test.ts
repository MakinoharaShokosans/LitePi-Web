/**
 * The project pane keeps its own files and metadata; `.pi/mcp.json` belongs to MCP settings.
 */

import { describe, expect, it } from "vitest";
import type { ProjectFileView } from "../../shared/types.ts";
import {
	emptyValue,
	fileMeta,
	projectFiles,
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

describe("emptyValue", () => {
	it("is the one dash every empty cell prints", () => {
		expect(emptyValue()).toBe("—");
	});

	it("is a single glyph, so it cannot be mistaken for a value with a space in it", () => {
		expect(emptyValue()).toHaveLength(1);
		expect(emptyValue().trim()).toBe(emptyValue());
	});
});

describe("projectFiles", () => {
	it("leaves project files visible but gives .pi/mcp.json to the MCP settings pane", () => {
		const settings = file({ path: ".pi/settings.json" });
		const mcp = file({ path: ".pi/mcp.json" });
		const agents = file({ path: "AGENTS.md", protected: false });

		expect(projectFiles([settings, mcp, agents])).toEqual([settings, agents]);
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
