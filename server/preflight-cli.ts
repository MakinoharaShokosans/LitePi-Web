/**
 * `litepi-web doctor`: the bridge's startup check, run on demand and printed in full.
 *
 * Startup reports only what needs attention, because a working start should not print a
 * wall of green. Asking for the check is a different question, so this prints every line.
 *
 * It runs the same check the bridge runs, in `dryRun` mode: nothing is renamed, written or
 * chmodded, so asking "is this machine healthy" cannot itself change the machine. What the
 * bridge would have changed is listed under `changes`, written as `would …`.
 */

import type { PreflightReport } from "../shared/types.ts";
import { loadConfig, readBridgeFileDetailed } from "./config.ts";
import { runPreflight } from "./preflight.ts";

/** The levels, padded to one column, so the ids line up under each other. */
const LEVEL_WIDTH = 5;
/** `ok` plus two spaces: the detail of a line starts under its id. */
const DETAIL_INDENT = " ".repeat(LEVEL_WIDTH + 2);

async function main(): Promise<number> {
	const configFile = readBridgeFileDetailed();
	if (configFile.syntaxError !== undefined) {
		// The same refusal as `server/main.ts`, because it is the same problem: no setting in
		// that file was read, so a report of the defaults would describe a bridge nobody runs.
		process.stderr.write(
			[
				`[doctor] litepi.config.json is not valid JSON: ${configFile.syntaxError}`,
				"[doctor] cannot check anything: no setting in that file was read, so host, port and password",
				"         would all fall back to their defaults.",
				"[doctor] fix the file, or delete it to use the defaults.",
				"",
			].join("\n"),
		);
		return 1;
	}

	const config = loadConfig(process.env, configFile.file);
	const report = await runPreflight(config, { configNotes: configFile.notes, dryRun: true });
	process.stdout.write(render(report));
	return report.ok ? 0 : 1;
}

function render(report: PreflightReport): string {
	const lines: string[] = [];
	for (const check of report.checks) {
		lines.push(`${check.level.padEnd(LEVEL_WIDTH)}  ${check.id}  ${check.title}`);
		if (check.detail !== undefined) lines.push(`${DETAIL_INDENT}${check.detail}`);
	}

	lines.push("changes:");
	if (report.changes.length === 0) lines.push("  nothing to change");
	for (const change of report.changes) lines.push(`  - ${change.detail}`);

	if (report.unmounted.length > 0) {
		lines.push("unmounted (left alone):");
		for (const cwd of report.unmounted) lines.push(`  ${cwd}`);
	}

	const errors = report.checks.filter((check) => check.level === "error").length;
	const warnings = report.checks.filter((check) => check.level === "warn").length;
	lines.push("", verdict(errors, warnings));
	return `${lines.join("\n")}\n`;
}

function verdict(errors: number, warnings: number): string {
	if (errors === 0 && warnings === 0) return "preflight: ok";
	const plural = (count: number, word: string): string => `${count} ${word}${count === 1 ? "" : "s"}`;
	return `preflight: ${plural(errors, "error")}, ${plural(warnings, "warning")}`;
}

process.exitCode = await main();
