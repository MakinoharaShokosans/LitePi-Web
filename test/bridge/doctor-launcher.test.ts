import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";

it("runs the doctor through the shell launcher and prints the actual preflight verdict", () => {
	const dir = mkdtempSync(join(tmpdir(), "litepi-doctor-"));
	try {
		const result = spawnSync("sh", [join(import.meta.dirname, "../../bin/litepi-web"), "doctor"], {
			cwd: dir,
			encoding: "utf8",
			timeout: 5000,
			env: {
				...process.env,
				PI_CODING_AGENT_DIR: dir,
				LITEPI_STATE_FILE: join(dir, "workspaces.json"),
				LITEPI_PI_BIN: join(dir, "missing-pi"),
			},
		});
		expect(result.error).toBeUndefined();
		expect(result.stderr).toBe("");
		expect(result.status).toBe(1);
		expect(result.stdout).toContain("pi.binary");
		expect(result.stdout).toContain("no runnable pi");
		expect(result.stdout).toContain("preflight:");
		expect(result.stdout).not.toContain("HTTP ready");
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});
