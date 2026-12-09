/**
 * Inlining a workspace file into a prompt: the size caps, the confinement, and the
 * magic-byte sniffing that decides whether an attachment reaches pi as an image.
 */

import { mkdir, mkdtemp, rm, symlink, truncate, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { inlineFile } from "../../server/workspace/files.ts";

const PNG_1X1 = Buffer.from(
	"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
	"base64",
);

let root: string;
let workspace: string;
let outside: string;

beforeEach(async () => {
	root = await mkdtemp(join(tmpdir(), "litepi-files-"));
	workspace = join(root, "ws");
	outside = join(root, "outside");
	await mkdir(workspace, { recursive: true });
	await mkdir(outside, { recursive: true });
});

afterEach(async () => {
	await rm(root, { recursive: true, force: true });
});

describe("inlineFile text", () => {
	it("returns the file's text", async () => {
		await writeFile(join(workspace, "notes.md"), "# hello\n");
		const file = await inlineFile(workspace, "notes.md");
		expect(file).toMatchObject({ kind: "text", text: "# hello\n" });
	});

	it("refuses a file over the text cap", async () => {
		await writeFile(join(workspace, "big.txt"), "x".repeat(200 * 1024 + 1));
		await expect(inlineFile(workspace, "big.txt")).rejects.toMatchObject({
			status: 413,
			message: expect.stringContaining("larger than 200 KB"),
		});
	});

	it("refuses a file with a null byte", async () => {
		await writeFile(join(workspace, "blob.dat"), Buffer.from([0x01, 0x00, 0x02]));
		await expect(inlineFile(workspace, "blob.dat")).rejects.toMatchObject({ status: 400 });
	});

	it("refuses a path that is not a file", async () => {
		await mkdir(join(workspace, "dir"));
		await expect(inlineFile(workspace, "dir")).rejects.toMatchObject({ status: 400 });
		await expect(inlineFile(workspace, "missing.txt")).rejects.toMatchObject({ status: 404 });
	});
});

describe("inlineFile confinement", () => {
	it("refuses a path that climbs out of the workspace", async () => {
		await writeFile(join(outside, "secret.txt"), "secret");
		await expect(inlineFile(workspace, "../outside/secret.txt")).rejects.toMatchObject({
			status: 403,
			message: expect.stringContaining("outside the workspace"),
		});
	});

	it("refuses an absolute path outside the workspace", async () => {
		await writeFile(join(outside, "secret.txt"), "secret");
		await expect(inlineFile(workspace, join(outside, "secret.txt"))).rejects.toMatchObject({ status: 403 });
	});

	it("refuses a link inside the workspace that points outside it", async () => {
		// The lexical check passes here — the path is `notes.md` — and the read is what follows
		// the link, so a repo carrying `notes.md -> ~/.ssh/id_rsa` would be sent to the model.
		await writeFile(join(outside, "secret.txt"), "secret");
		await symlink(join(outside, "secret.txt"), join(workspace, "notes.md"));
		await expect(inlineFile(workspace, "notes.md")).rejects.toMatchObject({
			status: 403,
			message: expect.stringContaining("outside the workspace"),
		});
	});

	it("accepts a path inside a nested directory", async () => {
		await mkdir(join(workspace, "src", "deep"), { recursive: true });
		await writeFile(join(workspace, "src", "deep", "a.ts"), "export {};\n");
		const file = await inlineFile(workspace, "src/deep/a.ts");
		expect(file).toMatchObject({ kind: "text", text: "export {};\n" });
	});
});

describe("inlineFile images", () => {
	it("sends a PNG as image content rather than text", async () => {
		await writeFile(join(workspace, "dot.png"), PNG_1X1);
		const file = await inlineFile(workspace, "dot.png");
		expect(file).toMatchObject({ kind: "image", image: { mimeType: "image/png" } });
		if (file.kind !== "image") throw new Error("expected an image");
		expect(Buffer.from(file.image.data, "base64")).toEqual(PNG_1X1);
	});

	it("sniffs by magic bytes, not by extension", async () => {
		await writeFile(join(workspace, "pretending.txt"), PNG_1X1);
		expect(await inlineFile(workspace, "pretending.txt")).toMatchObject({ kind: "image" });

		// A GIF header is enough; the rest of the file is not image data that matters here.
		await writeFile(join(workspace, "tiny.gif"), Buffer.concat([Buffer.from("GIF89a"), Buffer.alloc(20)]));
		expect(await inlineFile(workspace, "tiny.gif")).toMatchObject({ kind: "image" });
	});

	it("refuses an image over the 4 MB cap", async () => {
		const path = join(workspace, "huge.png");
		await writeFile(path, PNG_1X1);
		await truncate(path, 4 * 1024 * 1024 + 1);
		await expect(inlineFile(workspace, "huge.png")).rejects.toMatchObject({ status: 413 });
	});

	it("refuses a huge file that is not an image without reading it whole", async () => {
		// 1 GB sparse: reaching the size check before the read is the whole point.
		const path = join(workspace, "huge.bin");
		await writeFile(path, Buffer.alloc(0));
		await truncate(path, 1024 * 1024 * 1024);
		const before = process.memoryUsage().rss;
		await expect(inlineFile(workspace, "huge.bin")).rejects.toMatchObject({ status: 413 });
		expect(process.memoryUsage().rss - before).toBeLessThan(64 * 1024 * 1024);
	});
});
