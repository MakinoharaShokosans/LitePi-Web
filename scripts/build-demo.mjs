/**
 * Builds the static demo: the console with one transport, no bridge, no `/api` at all.
 *
 * The environment is set here rather than in the npm script so the same command builds on
 * Windows (where `VAR=value cmd` is not a shell prefix). `VITE_DEMO_ONLY` is compiled in, so
 * the bridge probe is not merely unused — it is not in the bundle.
 *
 * `--base` exists because GitHub Pages serves a project site from `/<repo>/`, and a page
 * mounted at `/` would 404 every asset on a URL that looks correct.
 */

import { spawnSync } from "node:child_process";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const args = process.argv.slice(2);
const baseIndex = args.indexOf("--base");
const base = baseIndex === -1 ? "/" : (args[baseIndex + 1] ?? "/");

const result = spawnSync(process.execPath, [join(root, "node_modules", "vite", "bin", "vite.js"), "build"], {
	cwd: root,
	stdio: "inherit",
	env: { ...process.env, VITE_DEMO_ONLY: "1", LITEPI_PAGES_BASE: base },
});

if (result.status !== 0) process.exit(result.status ?? 1);
console.log(`demo build: dist/web (base ${base}, demo transport only)`);
