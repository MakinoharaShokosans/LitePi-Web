/**
 * Turn review: the diff of the files a turn touched, and the revert that puts them back.
 *
 * The behaviour worth pinning is what the bridge refuses: a path that escapes the
 * workspace, a revert of a file git does not track, and a revert in a directory that is
 * not a repository. Everything git can answer is checked against a real repository.
 */

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { diffFiles, restoreFiles } from "../../server/workspace/diff.ts";

const original = "one\ntwo\nthree\n";

/** True when this machine has a git to run the repository cases against. */
const gitAvailable = (() => {
	try {
		execFileSync("git", ["--version"], { stdio: "ignore" });
		return true;
	} catch {
		return false;
	}
})();

let root: string;
let repo: string;

function git(...args: string[]): string {
	return execFileSync("git", ["-C", repo, "-c", "commit.gpgsign=false", ...args], { encoding: "utf8" });
}

beforeEach(() => {
	root = mkdtempSync(join(tmpdir(), "litepi-diff-"));
	repo = join(root, "repo");
	mkdirSync(repo, { recursive: true });
	git("init", "-q");
	git("config", "user.email", "test@litepi-web.invalid");
	git("config", "user.name", "litepi-web test");
	writeFileSync(join(repo, "app.ts"), original);
	git("add", ".");
	git("commit", "-q", "-m", "first");
});

afterEach(() => {
	rmSync(root, { recursive: true, force: true });
});

const describeWithGit = gitAvailable ? describe : describe.skip;

describeWithGit("diffFiles", () => {
	it("reports a modified tracked file with its line counts", async () => {
		writeFileSync(join(repo, "app.ts"), "one\ntwo changed\nthree\nfour\n");

		const payload = await diffFiles(repo, ["app.ts"]);

		expect(payload.git).toBe(true);
		expect(payload.files).toHaveLength(1);
		expect(payload.files[0]).toMatchObject({ path: "app.ts", insertions: 2, deletions: 1, revertable: true });
		expect(payload.files[0]?.diff).toContain("-two");
		expect(payload.files[0]?.diff).toContain("+two changed");
	});

	it("reports an untracked file as a path that cannot be reverted", async () => {
		writeFileSync(join(repo, "notes.txt"), "scratch\n");

		const [file] = (await diffFiles(repo, ["notes.txt"])).files;

		expect(file).toMatchObject({ path: "notes.txt", insertions: 1, deletions: 0, revertable: false });
		expect(file?.diff).toContain("+scratch");
	});

	it("reports an absent untracked file as an error", async () => {
		await expect(diffFiles(repo, ["missing.txt"])).rejects.toMatchObject({ code: "ENOENT" });
	});

	it("counts a file the turn deleted as deletions, still revertable", async () => {
		unlinkSync(join(repo, "app.ts"));

		const [file] = (await diffFiles(repo, ["app.ts"])).files;

		expect(file).toMatchObject({ insertions: 0, deletions: 3, revertable: true });
	});

	it("normalizes a path that points inside the workspace through a subdirectory", async () => {
		writeFileSync(join(repo, "app.ts"), "changed\n");

		const [file] = (await diffFiles(repo, ["./app.ts"])).files;

		expect(file?.path).toBe("app.ts");
	});

	it("answers a plain directory with no diffs instead of an error", async () => {
		const plain = join(root, "plain");
		mkdirSync(plain);
		writeFileSync(join(plain, "draft.txt"), "hi\n");

		expect(await diffFiles(plain, ["draft.txt"])).toEqual({ git: false, files: [] });
	});

	it("refuses a path that climbs out of the workspace", async () => {
		writeFileSync(join(root, "outside.txt"), "secret\n");

		await expect(diffFiles(repo, ["../outside.txt"])).rejects.toMatchObject({
			status: 403,
			message: expect.stringContaining("outside the workspace"),
		});
	});

	it("refuses a symlink that points out of the workspace", async () => {
		writeFileSync(join(root, "outside.txt"), "secret\n");
		symlinkSync(join(root, "outside.txt"), join(repo, "link.ts"));

		await expect(diffFiles(repo, ["link.ts"])).rejects.toMatchObject({ status: 403 });
	});

	it("refuses an empty path", async () => {
		await expect(diffFiles(repo, ["  "])).rejects.toMatchObject({ status: 400 });
	});
});

describeWithGit("restoreFiles", () => {
	it("puts a modified tracked file back to its committed state", async () => {
		writeFileSync(join(repo, "app.ts"), "rewritten\n");

		await restoreFiles(repo, ["app.ts"]);

		expect(readFileSync(join(repo, "app.ts"), "utf8")).toBe(original);
	});

	it("brings a deleted tracked file back", async () => {
		unlinkSync(join(repo, "app.ts"));

		await restoreFiles(repo, ["app.ts"]);

		expect(readFileSync(join(repo, "app.ts"), "utf8")).toBe(original);
	});

	it("refuses a file git does not track", async () => {
		writeFileSync(join(repo, "notes.txt"), "scratch\n");

		await expect(restoreFiles(repo, ["notes.txt"])).rejects.toMatchObject({
			status: 400,
			message: expect.stringContaining("does not track"),
		});
	});

	it("checks every path before restoring any of them", async () => {
		writeFileSync(join(repo, "app.ts"), "rewritten\n");
		writeFileSync(join(repo, "notes.txt"), "scratch\n");

		await expect(restoreFiles(repo, ["app.ts", "notes.txt"])).rejects.toMatchObject({ status: 400 });
		expect(readFileSync(join(repo, "app.ts"), "utf8")).toBe("rewritten\n");
	});

	it("refuses a directory that is not a git repository", async () => {
		const plain = join(root, "plain");
		mkdirSync(plain);
		writeFileSync(join(plain, "draft.txt"), "hi\n");

		await expect(restoreFiles(plain, ["draft.txt"])).rejects.toMatchObject({
			status: 400,
			message: expect.stringContaining("not a git repository"),
		});
		expect(existsSync(join(plain, "draft.txt"))).toBe(true);
	});

	it("refuses a path outside the workspace before asking git anything", async () => {
		await expect(restoreFiles(repo, ["../outside.txt"])).rejects.toMatchObject({ status: 403 });
	});
});
