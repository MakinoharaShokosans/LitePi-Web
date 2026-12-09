/**
 * The 项目目录 panel's tree: one flat listing in, directories first and nested.
 *
 * The bridge lists a parent before its children but a page can start anywhere, so the
 * builder has to survive a missing parent, and a directory has to stay above the files
 * that sit beside it whatever order the walk came back in.
 */

import { describe, expect, it } from "vitest";
import type { FileEntry } from "../../web/src/api/types.ts";
import { buildTree } from "../../web/src/features/inspector/FilesPanel.tsx";

const entry = (path: string, isDir = false): FileEntry => ({ path, isDir });

function shape(nodes: ReturnType<typeof buildTree>): unknown[] {
	return nodes.map((node) =>
		node.dir ? { [node.name]: shape(node.children) } : node.name,
	);
}

describe("the files panel tree", () => {
	it("nests a directory's children and lists directories before files", () => {
		const tree = buildTree([
			entry("z.txt"),
			entry("src", true),
			entry("src/a.ts"),
			entry("src/lib", true),
			entry("src/lib/b.ts"),
			entry("a.md"),
		]);

		expect(shape(tree)).toEqual([{ src: [{ lib: ["b.ts"] }, "a.ts"] }, "a.md", "z.txt"]);
	});

	it("keeps a child whose parent never arrived under a synthesized directory", () => {
		expect(shape(buildTree([entry("missing/child.ts")]))).toEqual([{ missing: ["child.ts"] }]);
	});

	it("keeps the listing's own leaf paths intact for the @ reference", () => {
		const tree = buildTree([entry("src", true), entry("src/deep/file.ts")]);
		const src = tree[0];
		expect(src?.path).toBe("src");
		expect(src?.children.map((child) => child.path)).toEqual(["src/deep"]);
		expect(src?.children[0]?.children.map((child) => child.path)).toEqual(["src/deep/file.ts"]);
	});
});
