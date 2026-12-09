/**
 * The memo both readers of a session file go through.
 *
 * What it protects: a page of a long conversation used to re-parse the whole file, and a
 * sidebar listing re-read every session on disk. The stamp — `mtime` and `size` — is what
 * makes the reuse safe while pi is still writing the file, so the tests are about the stamp
 * changing, the failed read not being remembered, and the oldest entry leaving first.
 */

import { mkdtempSync, rmSync, writeFileSync, appendFileSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createFileMemo } from "../../server/sessions/read-cache.ts";

let dir: string;
let file: string;

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), "litepi-memo-"));
	file = join(dir, "session.jsonl");
	writeFileSync(file, "one\n");
});

afterEach(() => {
	rmSync(dir, { recursive: true, force: true });
});

/** A parser that counts how often it actually ran, which is the property under test. */
function counts(): { parse: (path: string) => Promise<string>; calls: () => number } {
	let calls = 0;
	return {
		parse: async (path: string) => {
			calls += 1;
			return `${path}:${calls}`;
		},
		calls: () => calls,
	};
}

describe("a file memo", () => {
	it("parses once and serves the same value while the file is unchanged", async () => {
		const memo = createFileMemo<string>(2);
		const { parse, calls } = counts();

		const first = await memo.read(file, parse);
		const second = await memo.read(file, parse);

		expect(second).toBe(first);
		expect(calls()).toBe(1);
	});

	it("parses again after an append, because a running turn changes the stamp", async () => {
		const memo = createFileMemo<string>(2);
		const { parse, calls } = counts();

		await memo.read(file, parse);
		appendFileSync(file, "two\n");
		await memo.read(file, parse);

		expect(calls()).toBe(2);
	});

	it("parses again when only the mtime moved", async () => {
		const memo = createFileMemo<string>(2);
		const { parse, calls } = counts();

		await memo.read(file, parse);
		utimesSync(file, new Date(Date.now() - 5000), new Date(Date.now() - 5000));
		await memo.read(file, parse);

		expect(calls()).toBe(2);
	});

	it("holds no more files than its capacity, dropping the least recently used", async () => {
		const memo = createFileMemo<string>(2);
		const { parse, calls } = counts();
		const second = join(dir, "second.jsonl");
		const third = join(dir, "third.jsonl");
		writeFileSync(second, "two\n");
		writeFileSync(third, "three\n");

		await memo.read(file, parse);
		await memo.read(second, parse);
		// Touching the first makes the second the oldest, so the third must evict it.
		await memo.read(file, parse);
		await memo.read(third, parse);
		expect(memo.size).toBe(2);

		await memo.read(file, parse);
		expect(calls()).toBe(3);
		await memo.read(second, parse);
		expect(calls()).toBe(4);
	});

	it("shares one parse between two callers that arrive together", async () => {
		const memo = createFileMemo<string>(2);
		const { parse, calls } = counts();

		const [left, right] = await Promise.all([memo.read(file, parse), memo.read(file, parse)]);

		expect(left).toBe(right);
		expect(calls()).toBe(1);
	});

	it("remembers no failure, so the next read tries again", async () => {
		const memo = createFileMemo<string>(2);
		let calls = 0;
		const parse = async (): Promise<string> => {
			calls += 1;
			throw new Error("unreadable");
		};

		await expect(memo.read(file, parse)).rejects.toThrow("unreadable");
		await expect(memo.read(file, parse)).rejects.toThrow("unreadable");

		expect(calls).toBe(2);
		expect(memo.size).toBe(0);
	});

	it("refuses a file that is gone instead of parsing it", async () => {
		const memo = createFileMemo<string>(2);
		const { parse, calls } = counts();
		const missing = join(dir, "missing.jsonl");

		await expect(memo.read(missing, parse)).rejects.toThrow("no file to read");
		expect(calls()).toBe(0);
	});

	it("hands the parser the stat it already took", async () => {
		const memo = createFileMemo<number>(2);
		const size = await memo.read(file, async (_path, info) => info.size);
		expect(size).toBe(4);
	});
});
