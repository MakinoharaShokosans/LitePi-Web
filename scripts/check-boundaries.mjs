#!/usr/bin/env node
/**
 * Four boundaries this repo relies on, plus the size budget that stops a refactor from
 * quietly growing back. Run by `npm run check`, so a rule that is not enforced here is only
 * a habit.
 *
 *   1. `server/` never imports the browser bundle.
 *   2. `web/src/` never imports the bridge.
 *   3. `shared/` imports nothing of ours: it is the wire contract both sides read.
 *   4. a feature may not import another feature. It may import `api`, `state`, `primitives`,
 *      `tokens` and `shared`. The three exceptions carry their reason below.
 *
 * And file size: a module past 500 lines is refused, past 400 is reported. The files that
 * were already past 500 when this check was written are listed with their size at that
 * moment; they may shrink but not grow, and an entry that no longer needs to be excused is
 * reported so it can be deleted.
 */

import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, posix, sep } from "node:path";

const ROOT = process.cwd();
const SOURCE_DIRS = ["server", "shared", "web/src"];
const EXTENSIONS = new Set([".ts", ".tsx"]);
const SIZE_FAIL = 500;
const SIZE_WARN = 400;

/** A feature importing another feature: the reason has to be worth writing down. */
const FEATURE_EDGES = {
	"settings -> providers": "the settings dialog hosts the provider editor; the panel is the editor",
};

/** State modules that must render nothing, and so may not import React. */
const RENDER_FREE = ["reducer.ts", "turns.ts", "events.ts", "types.ts", "queue.ts", "wire.ts", "labels.ts"];

/** Files already past the fail budget, with their size when the budget was written. */
const GRANDFATHERED = {
	"server/api/session.ts": 702,
	"server/preflight.ts": 603,
	"server/providers.ts": 737,
	"server/sessions.ts": 631,
	"shared/types.ts": 710,
	"web/src/api/client.ts": 665,
	"web/src/api/mock-transport.ts": 1004,
	"web/src/features/providers/ProvidersPanel.module.css": 709,
	"web/src/features/providers/ProvidersPanel.tsx": 1001,
	"web/src/features/settings/SettingsDialog.module.css": 715,
	"web/src/features/sidebar/WorkspaceSidebar.module.css": 727,
	"web/src/features/sidebar/WorkspaceSidebar.tsx": 635,
	"web/src/features/stream/EngineeringComposer.tsx": 716,
	"web/src/features/stream/InferenceStream.module.css": 625,
	"web/src/features/stream/InferenceStream.tsx": 837,
	"web/src/primitives/SvgIcon.tsx": 509,
	"web/src/state/console-store.tsx": 1021,
};

const violations = [];
const warnings = [];

/** Every source file under the directories this check owns, repo-relative and POSIX-slashed. */
function sourceFiles() {
	const found = [];
	const walk = (dir) => {
		for (const name of readdirSync(join(ROOT, dir))) {
			const path = `${dir}/${name}`;
			const stat = statSync(join(ROOT, path));
			if (stat.isDirectory()) walk(path);
			else if (EXTENSIONS.has(path.slice(path.lastIndexOf(".")))) found.push(path);
		}
	};
	for (const dir of SOURCE_DIRS) walk(dir);
	return found;
}

/** The specifiers a file imports, with the line each one sits on. */
function importsOf(source) {
	const found = [];
	const pattern = /(?:from\s+|import\s*\()"([^"]+)"/g;
	const lines = source.split("\n");
	for (const [index, line] of lines.entries()) {
		pattern.lastIndex = 0;
		let match = pattern.exec(line);
		while (match !== null) {
			found.push({ specifier: match[1], line: index + 1 });
			match = pattern.exec(line);
		}
	}
	return found;
}

/** The repo-relative path a relative specifier points at, or null for a package import. */
function targetOf(file, specifier) {
	if (!specifier.startsWith(".")) return null;
	const resolved = posix.normalize(join(dirname(file), specifier).split(sep).join("/"));
	return resolved.replace(/^\.\//, "");
}

function featureOf(file) {
	const match = /^web\/src\/features\/([^/]+)\//.exec(file);
	return match === null ? null : match[1];
}

for (const file of sourceFiles()) {
	const source = readFileSync(join(ROOT, file), "utf8");
	const lines = source.split("\n").length;
	const budget = GRANDFATHERED[file];
	if (lines > SIZE_FAIL && (budget === undefined || lines > budget)) {
		violations.push(
			budget === undefined
				? `${file}: ${lines} lines, budget ${SIZE_FAIL}. Split it, or excuse it in scripts/check-boundaries.mjs with a reason.`
				: `${file}: ${lines} lines, was ${budget} when it was excused. It may shrink, not grow.`,
		);
	} else if (lines > SIZE_WARN && budget === undefined) {
		warnings.push(`${file}: ${lines} lines, over the ${SIZE_WARN}-line warning line.`);
	}
	if (budget !== undefined && lines <= SIZE_WARN) {
		warnings.push(`${file}: ${lines} lines, no longer needs its excuse in scripts/check-boundaries.mjs.`);
	}

	for (const { specifier, line } of importsOf(source)) {
		const where = `${file}:${line}`;
		// The reducer and its helpers stay free of React so a test can drive them without
		// a renderer; the provider half of the store is where React belongs.
		if (RENDER_FREE.some((name) => file === `web/src/state/${name}`) && /^(react|react-dom)/.test(specifier)) {
			violations.push(`${where}: ${specifier} in a render-free state module; put it in console-store.tsx.`);
		}
		const target = targetOf(file, specifier);
		if (target === null) continue;

		if (file.startsWith("server/") && target.startsWith("web/")) {
			violations.push(`${where}: the bridge may not import the browser bundle (${target}).`);
		}
		if (file.startsWith("web/") && target.startsWith("server/")) {
			violations.push(`${where}: the browser may not import the bridge (${target}).`);
		}
		if (file.startsWith("shared/") && !target.startsWith("shared/")) {
			violations.push(`${where}: shared/ is the wire contract and imports nothing of ours (${target}).`);
		}

		const from = featureOf(file);
		const to = featureOf(target);
		if (from !== null && to !== null && from !== to) {
			const edge = `${from} -> ${to}`;
			const reason = FEATURE_EDGES[edge];
			if (reason === undefined) {
				violations.push(
					`${where}: feature ${from} imports feature ${to}. Move the shared piece into primitives/ or state/, or excuse it in scripts/check-boundaries.mjs.`,
				);
			} else {
				warnings.push(`${where}: ${edge} (${reason}).`);
			}
		}
	}
}

for (const warning of warnings) process.stdout.write(`  note  ${warning}\n`);
if (violations.length > 0) {
	for (const violation of violations) process.stderr.write(`  bad   ${violation}\n`);
	process.stderr.write(`\n${violations.length} boundary violation(s).\n`);
	process.exit(1);
}
process.stdout.write(`Boundaries hold (${sourceFiles().length} files).\n`);
