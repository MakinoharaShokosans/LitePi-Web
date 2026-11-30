/**
 * The two reports the demo fabricates: the startup preflight and a git diff. Neither has a
 * bridge behind it, so both are fixed shapes.
 */

import type { DiffPayload, PreflightReport } from "../types.ts";

/** The demo has no bridge to check: one info line says so and nothing is listed. */
export function demoPreflightReport(): PreflightReport {
	return {
		ok: true,
		ranAt: new Date().toISOString(),
		durationMs: 0,
		checks: [{ id: "demo", level: "info", title: "演示通道", detail: "未连接 bridge，启动检查不可用" }],
		changes: [],
		unmounted: [],
	};
}

/** The demo claims a clean git tree and hands every requested path the same one-line diff. */
export function demoDiffPayload(paths: string[]): DiffPayload {
	return {
		git: true,
		files: paths.map((path) => ({
			path,
			diff: `--- a/${path}\n+++ b/${path}\n@@ -1,2 +1,3 @@\n const before = 1;\n+const added = 2;\n const after = 3;\n`,
			insertions: 1,
			deletions: 0,
			revertable: true,
		})),
	};
}
