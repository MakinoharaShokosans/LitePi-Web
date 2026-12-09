/**
 * The demo's filesystem fixtures: the tree the `@` menu and the file panel list, and the
 * fake home the directory picker browses.
 */

import type { FileEntry, FsListing } from "../types.ts";

/** The demo tree mirrors this repository, so the `@` menu and the file panel read as real. */
const DEMO_DIRS = [
	"bin",
	"docs",
	"scripts",
	"server",
	"shared",
	"test",
	"web",
	"web/src",
	"web/src/api",
	"web/src/features",
	"web/src/features/inspector",
	"web/src/features/stream",
	"web/src/state",
	"web/src/tokens",
];

const DEMO_TEXTS = [
	"CHANGELOG.md",
	"README.md",
	"package.json",
	"vite.config.ts",
	"bin/litepi-web",
	"docs/screenshot.png",
	"scripts/dev.mjs",
	"scripts/generate-provider-catalog.mjs",
	"server/auth.ts",
	"server/config.ts",
	"server/files.ts",
	"server/main.ts",
	"server/preflight.ts",
	"server/routes.ts",
	"server/session-pool.ts",
	"server/sessions.ts",
	"shared/types.ts",
	"test/console/files-panel.test.ts",
	"web/index.html",
	"web/src/App.tsx",
	"web/src/api/client.ts",
	"web/src/features/inspector/FilesPanel.tsx",
	"web/src/features/stream/EngineeringComposer.tsx",
	"web/src/state/console-store.tsx",
	"web/src/tokens/global.css",
];

export const DEMO_FILES: FileEntry[] = [
	...DEMO_DIRS.map((path) => ({ path, isDir: true })),
	...DEMO_TEXTS.map((path) => ({ path, isDir: false })),
];

/** The demo's home directory: the picker starts here and every root points at it. */
const DEMO_HOME = "/home/dev";

/**
 * A small fake tree: the picker is about navigating, and three levels show navigation
 * without pretending to know this machine's layout.
 */
const DEMO_FS_TREE: Record<string, string[]> = {
	[DEMO_HOME]: ["litepi-web", "notes", ".config"],
	[`${DEMO_HOME}/litepi-web`]: ["docs", "server", "web", ".git"],
	[`${DEMO_HOME}/litepi-web/docs`]: [],
	[`${DEMO_HOME}/notes`]: ["2025"],
	[`${DEMO_HOME}/notes/2025`]: [],
	[DEMO_HOME + "/.config"]: [],
};

/** One directory of the demo tree; a path outside it fails the way the bridge fails. */
export function demoDirectoryListing(path: string): Promise<FsListing> {
	const current = path === "" ? DEMO_HOME : path;
	const names = DEMO_FS_TREE[current];
	if (names === undefined) {
		return Promise.reject(new Error(`不是目录，或演示数据里没有：${current}`));
	}
	const parent = current === "/" ? null : current.slice(0, current.lastIndexOf("/")) || "/";
	return Promise.resolve({
		path: current,
		parent,
		separator: "/",
		home: DEMO_HOME,
		roots: [
			{ label: "~", path: DEMO_HOME },
			{ label: "/", path: "/" },
		],
		entries: names.map((name) => ({
			name,
			path: current === "/" ? `/${name}` : `${current}/${name}`,
			hidden: name.startsWith("."),
		})),
		truncated: false,
		problems: [],
	});
}
