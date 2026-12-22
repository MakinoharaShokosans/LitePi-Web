import { mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { openRunLog } from "../../server/run-log.ts";

it("exposes only the latest run, even while the old bridge still writes", async () => {
	const directory = await mkdtemp(join(tmpdir(), "litepi-run-log-"));
	const first = await openRunLog(directory);
	let latest: Awaited<ReturnType<typeof openRunLog>> = null;
	try {
		if (first === null) throw new Error("did not open first run log");
		first.record("bridge.start", { pid: 1 });
		latest = await openRunLog(directory);
		if (latest === null) throw new Error("did not open latest run log");
		latest.record("bridge.start", { pid: 2 });
		first.record("bridge.shutdown.done");
		await first.close();
		latest.record("http.ready", { ms: 14 });
		await latest.close();

		expect(await readdir(directory)).toEqual(["startup.log"]);
		const lines = (await readFile(latest.path, "utf8")).trim().split("\n").map(line => JSON.parse(line));
		expect(lines).toEqual([
			{ at: expect.any(String), event: "bridge.start", pid: 2 },
			{ at: expect.any(String), event: "http.ready", ms: 14 },
		]);
		if (process.platform !== "win32") expect((await stat(latest.path)).mode & 0o077).toBe(0);
	} finally {
		await first?.close();
		await latest?.close();
		await rm(directory, { recursive: true, force: true });
	}
});

it("reports an inaccessible log location without preventing the bridge from starting", async () => {
	const directory = await mkdtemp(join(tmpdir(), "litepi-run-log-"));
	const stderr = vi.spyOn(process.stderr, "write").mockReturnValue(true);
	try {
		const notADirectory = join(directory, "file");
		await writeFile(notADirectory, "");
		expect(await openRunLog(notADirectory)).toBeNull();
		expect(stderr).toHaveBeenCalledWith(expect.stringContaining("cannot write startup.log"));
	} finally {
		stderr.mockRestore();
		await rm(directory, { recursive: true, force: true });
	}
});
