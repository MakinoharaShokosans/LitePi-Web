/**
 * The bridge's startup check: what this machine can run, and which remembered projects are
 * gone well enough to be forgotten.
 *
 * Every case runs against an in-memory machine through `PreflightDeps`: the states worth
 * checking (an unmounted drive, a corrupt state file, a pi binary that does not start) are
 * not states a real disk produces on demand, and the check is allowed to rename files and
 * chmod secrets, so a real run would change the machine running the test.
 */

import { dirname, join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { BridgeConfig } from "../../server/config.ts";
import { describeJsonError } from "../../server/http/json-error.ts";
import { atLeast, inspectState, runPreflight, type PreflightDeps } from "../../server/preflight/index.ts";
import type { BridgeState } from "../../server/store.ts";
import type { PreflightChange, PreflightCheck, PreflightReport } from "../../shared/types.ts";

const AGENT_DIR = "/agent";
const PI_BIN = join(AGENT_DIR, "bin", "pi");
const STATE_DIR = join(AGENT_DIR, "litepi-web");
const STATE_FILE = join(STATE_DIR, "workspaces.json");
const SESSION_DIR = join(AGENT_DIR, "sessions", "proj");
const SESSION_FILE = join(SESSION_DIR, "s1.jsonl");
/** The fixed clock, so the trash directory and the quarantine suffix are predictable. */
const NOW = new Date("2026-01-01T00:00:00.000Z");
const STAMP = "2026-01-01T00-00-00-000";
const TRASH = join(STATE_DIR, "trash", STAMP);

type Probe = "ok" | "missing" | "denied";

/** What the fake machine answers: `probe` reads `dirs`, `denied` and `executable`. */
interface Machine {
	dirs: Set<string>;
	files: Map<string, string>;
	/** Answers `denied`, the way an unreadable directory does. */
	denied: Set<string>;
	executable: Set<string>;
	/** pi's session tree, as `listProjects` reports it. */
	projects: { cwd: string; exists: boolean; sessions: { path: string }[] }[];
	version: string | null;
	free: number | null;
	nodeVersion: string;
	/** Every rename, removed directory and chmod performed, so a dry run can prove it did none. */
	renames: { from: string; to: string }[];
	removed: string[];
	chmods: { path: string; mode: number }[];
}

/** A healthy machine: agent directory, sessions, a built web UI, a working pi. */
function newMachine(): Machine {
	return {
		dirs: new Set([AGENT_DIR, join(AGENT_DIR, "sessions"), "/app/web", "/work"]),
		files: new Map(),
		denied: new Set(),
		executable: new Set([PI_BIN]),
		projects: [],
		version: "0.5.2",
		free: 10 * 1024 * 1024 * 1024,
		nodeVersion: "22.18.0",
		renames: [],
		removed: [],
		chmods: [],
	};
}

function config(overrides: Partial<BridgeConfig> = {}): BridgeConfig {
	return {
		host: "127.0.0.1",
		port: 4319,
		cwd: "/work",
		agentDir: AGENT_DIR,
		piBin: PI_BIN,
		piArgs: [],
		webRoot: "/app/web",
		stateFile: STATE_FILE,
		cwdFromEnv: false,
		allowOrigins: [],
		startupOpenSession: false,
		idleTimeoutMs: 3_600_000,
		...overrides,
	};
}

/** Moves a file or a whole tree, the way `rename(2)` does; throws when the source is gone. */
function movePath(machine: Machine, from: string, to: string): void {
	const inside = (path: string) => path === from || path.startsWith(`${from}/`);
	const files = [...machine.files].filter(([path]) => inside(path));
	const dirs = [...machine.dirs].filter((path) => inside(path));
	if (files.length === 0 && dirs.length === 0) throw new Error(`ENOENT: rename '${from}'`);
	for (const [path, text] of files) {
		machine.files.delete(path);
		machine.files.set(`${to}${path.slice(from.length)}`, text);
	}
	for (const path of dirs) {
		machine.dirs.delete(path);
		machine.dirs.add(`${to}${path.slice(from.length)}`);
	}
}

function depsFor(machine: Machine): PreflightDeps {
	return {
		readFile: async (path) => {
			const text = machine.files.get(path);
			if (text === undefined) throw new Error(`ENOENT: open '${path}'`);
			return text;
		},
		writeFile: async (path, text) => {
			machine.files.set(path, text);
			machine.dirs.add(dirname(path));
		},
		rename: async (from, to) => {
			machine.renames.push({ from, to });
			movePath(machine, from, to);
		},
		mkdir: async (path) => {
			machine.dirs.add(path);
		},
		chmod: async (path, mode) => {
			machine.chmods.push({ path, mode });
		},
		listDir: async (path) => {
			const names = new Set<string>();
			const inside = (entry: string) => entry.startsWith(`${path}/`);
			for (const dir of machine.dirs) {
				if (inside(dir)) names.add(dir.slice(path.length + 1).split("/")[0] ?? "");
			}
			for (const file of machine.files.keys()) {
				if (inside(file)) names.add(file.slice(path.length + 1).split("/")[0] ?? "");
			}
			return [...names];
		},
		removeDir: async (path) => {
			if (!machine.dirs.has(path)) throw new Error(`ENOENT: rmdir '${path}'`);
			machine.removed.push(path);
			machine.dirs.delete(path);
		},
		executable: async (path) => machine.executable.has(path),
		probe: async (path) => {
			if (machine.denied.has(path)) return "denied";
			return machine.dirs.has(path) ? "ok" : "missing";
		},
		freeBytes: async () => machine.free,
		listProjects: async () => machine.projects,
		readState: async (path) => {
			const text = machine.files.get(path);
			if (text === undefined) throw new Error(`ENOENT: open '${path}'`);
			const parsed = JSON.parse(text) as BridgeState;
			return {
				workspaces: parsed.workspaces ?? [],
				...(parsed.active === undefined ? {} : { active: parsed.active }),
				...(parsed.lastSession === undefined ? {} : { lastSession: parsed.lastSession }),
			};
		},
		writeState: async (path, state) => {
			machine.files.set(path, `${JSON.stringify(state, null, 2)}\n`);
		},
		piVersion: async () => machine.version,
		now: () => NOW,
		nodeVersion: machine.nodeVersion,
	};
}

/** The text of a file on the fake machine, so its absence is a failure, not `undefined`. */
function textAt(machine: Machine, path: string): string {
	const text = machine.files.get(path);
	if (text === undefined) throw new Error(`the check wrote nothing to ${path}`);
	return text;
}

/** Every file with its contents, for "nothing was written" comparisons. */
function fileTree(machine: Machine): Record<string, string> {
	return Object.fromEntries([...machine.files].sort(([left], [right]) => left.localeCompare(right)));
}

function checkById(report: PreflightReport, id: string): PreflightCheck | undefined {
	return report.checks.find((entry) => entry.id === id);
}

function changesOf(report: PreflightReport, kind: PreflightChange["kind"]): PreflightChange[] {
	return report.changes.filter((entry) => entry.kind === kind);
}

/** A probe answering from a table, so a remembered workspace list is one literal. */
function probes(answers: Record<string, Probe>): (path: string) => Promise<Probe> {
	return async (path) => answers[path] ?? "missing";
}

describe("inspectState", () => {
	it("keeps what is there and prunes what its surviving parent proves deleted", async () => {
		const inspection = await inspectState(
			{ workspaces: ["/home/me/app", "/home/me/gone"] },
			probes({ "/home/me/app": "ok", "/home/me/gone": "missing", "/home/me": "ok" }),
		);

		expect(inspection.keep.workspaces).toEqual(["/home/me/app"]);
		expect(inspection.pruned).toEqual(["/home/me/gone"]);
		expect(inspection.unmounted).toEqual([]);
	});

	it("calls a workspace whose parent is gone too unmounted, not deleted", async () => {
		const inspection = await inspectState({ workspaces: ["/media/usb/proj"], active: "/media/usb/proj" }, probes({}));

		expect(inspection.unmounted).toEqual(["/media/usb/proj"]);
		expect(inspection.pruned).toEqual([]);
		// Unmounted is handed back as it was: an external drive must come back with its entry.
		expect(inspection.keep).toEqual({ workspaces: ["/media/usb/proj"], active: "/media/usb/proj" });
	});

	it("calls a denied probe unmounted, because a permission error proves nothing", async () => {
		const inspection = await inspectState(
			{ workspaces: ["/home/other/proj"] },
			probes({ "/home/other/proj": "denied", "/home/other": "ok" }),
		);

		expect(inspection.unmounted).toEqual(["/home/other/proj"]);
		expect(inspection.pruned).toEqual([]);
	});

	it("drops a pruned workspace's last session and keeps the others", async () => {
		const inspection = await inspectState(
			{ workspaces: ["/home/me/app", "/home/me/gone"], lastSession: { "/home/me/app": "/s/a.jsonl", "/home/me/gone": "/s/g.jsonl" } },
			probes({ "/home/me/app": "ok", "/home/me/gone": "missing", "/home/me": "ok" }),
		);

		expect(inspection.keep.lastSession).toEqual({ "/home/me/app": "/s/a.jsonl" });
	});

	it("moves active off a pruned workspace onto the last survivor", async () => {
		const inspection = await inspectState(
			{ workspaces: ["/home/me/one", "/home/me/two", "/home/me/gone"], active: "/home/me/gone" },
			probes({ "/home/me/one": "ok", "/home/me/two": "ok", "/home/me/gone": "missing", "/home/me": "ok" }),
		);

		expect(inspection.keep.active).toBe("/home/me/two");
	});
});

/** One remembered workspace that is gone (`/work` is there, `/work/gone` is not), plus a live one. */
function withDeletedProject(): Machine {
	const machine = newMachine();
	machine.dirs.add("/work/live");
	machine.dirs.add(SESSION_DIR);
	machine.files.set(SESSION_FILE, '{"type":"session","id":"s1"}\n');
	machine.files.set(
		STATE_FILE,
		`${JSON.stringify({ workspaces: ["/work/live", "/work/gone"], active: "/work/gone", lastSession: { "/work/gone": SESSION_FILE } }, null, 2)}\n`,
	);
	machine.projects = [{ cwd: "/work/gone", exists: false, sessions: [{ path: SESSION_FILE }] }];
	return machine;
}

describe("pruning a deleted project", () => {
	it("moves its sessions to the trash and drops it from the state file", async () => {
		const machine = withDeletedProject();

		const report = await runPreflight(config(), { deps: depsFor(machine) });

		expect(report.ok).toBe(true);
		// The session folder is renamed into the trash under its own name, with a manifest of the move.
		expect(machine.files.has(SESSION_FILE)).toBe(false);
		expect(textAt(machine, join(TRASH, "proj", "s1.jsonl"))).toContain('"id":"s1"');
		const manifest = JSON.parse(textAt(machine, join(TRASH, "manifest.json"))) as {
			movedAt: string;
			moves: { cwd: string; from: string; to: string }[];
		};
		expect(manifest.movedAt).toBe(NOW.toISOString());
		expect(manifest.moves).toEqual([{ cwd: "/work/gone", from: SESSION_DIR, to: join(TRASH, "proj") }]);

		// The state file keeps the survivor, moves active onto it and forgets the dead session.
		expect(JSON.parse(textAt(machine, STATE_FILE))).toEqual({ workspaces: ["/work/live"], active: "/work/live" });
		expect(checkById(report, "workspaces")?.title).toBe("1 project remembered");
		expect(changesOf(report, "workspace_pruned")).toEqual([
			{ kind: "workspace_pruned", detail: expect.stringContaining("removed it from the project list"), cwd: "/work/gone" },
		]);
		const [trashed] = changesOf(report, "sessions_trashed");
		expect(trashed?.trashPath).toBe(TRASH);
		expect(trashed?.detail).toContain("moved 1 session folder to");
	});

	it("reports the same moves as a dry run and touches nothing", async () => {
		const machine = withDeletedProject();
		const before = fileTree(machine);

		const report = await runPreflight(config(), { deps: depsFor(machine), dryRun: true });

		expect(fileTree(machine)).toEqual(before);
		expect(machine.renames).toEqual([]);
		expect(machine.files.has(join(TRASH, "manifest.json"))).toBe(false);
		const [trashed] = changesOf(report, "sessions_trashed");
		expect(trashed?.trashPath).toBe(TRASH);
		expect(trashed?.detail).toContain("would move 1 session folder to");
		expect(changesOf(report, "workspace_pruned")[0]?.detail).toContain("would be removed from the project list");
		expect(checkById(report, "workspaces")?.title).toBe("2 projects remembered");
	});
});

/** A session folder the state file never remembered, as a pi run from a terminal leaves it. */
function withSessionOnlyProject(): Machine {
	const machine = newMachine();
	machine.dirs.add("/work");
	machine.dirs.add("/work/live");
	machine.dirs.add(SESSION_DIR);
	machine.files.set(SESSION_FILE, '{"type":"session","id":"s1"}\n');
	machine.files.set(STATE_FILE, `${JSON.stringify({ workspaces: ["/work/live"] }, null, 2)}\n`);
	machine.projects = [{ cwd: "/work/ghost", exists: false, sessions: [{ path: SESSION_FILE }] }];
	return machine;
}

describe("a dead project only the session tree knows about", () => {
	it("moves its folder to the trash, because that tree is where the sidebar comes from", async () => {
		const machine = withSessionOnlyProject();

		const report = await runPreflight(config(), { deps: depsFor(machine) });

		expect(report.ok).toBe(true);
		expect(machine.files.has(SESSION_FILE)).toBe(false);
		expect(textAt(machine, join(TRASH, "proj", "s1.jsonl"))).toContain('"id":"s1"');
		// The state file never held it, so it is not rewritten; the tree is what changes.
		expect(JSON.parse(textAt(machine, STATE_FILE))).toEqual({ workspaces: ["/work/live"] });
		expect(changesOf(report, "workspace_pruned")).toEqual([
			{
				kind: "workspace_pruned",
				detail: expect.stringContaining("its sessions were removed from the list"),
				cwd: "/work/ghost",
			},
		]);
		expect(changesOf(report, "sessions_trashed")[0]?.detail).toContain("moved 1 session folder to");
		expect(checkById(report, "sessions.projects")?.title).toBe("1 project in the session tree");
	});

	it("reports it and touches nothing on a dry run", async () => {
		const machine = withSessionOnlyProject();
		const before = fileTree(machine);

		const report = await runPreflight(config(), { deps: depsFor(machine), dryRun: true });

		expect(fileTree(machine)).toEqual(before);
		expect(machine.renames).toEqual([]);
		expect(changesOf(report, "sessions_trashed")[0]?.detail).toContain("would move");
		expect(changesOf(report, "workspace_pruned")[0]?.detail).toContain("would be removed");
	});

	it("leaves it alone when its parent is gone too, and says why", async () => {
		const machine = newMachine();
		machine.dirs.add(SESSION_DIR);
		machine.files.set(SESSION_FILE, '{"type":"session","id":"s1"}\n');
		machine.projects = [{ cwd: "/media/usb/proj", exists: false, sessions: [{ path: SESSION_FILE }] }];

		const report = await runPreflight(config(), { deps: depsFor(machine) });

		expect(machine.renames).toEqual([]);
		expect(report.unmounted).toEqual(["/media/usb/proj"]);
		expect(changesOf(report, "workspace_pruned")).toEqual([]);
		expect(report.checks.filter((entry) => entry.id === "workspace.unmounted")).toHaveLength(1);
	});

	it("says nothing about a folder that holds only live projects", async () => {
		const machine = newMachine();
		machine.dirs.add("/work");
		machine.dirs.add("/work/alive");
		machine.dirs.add(SESSION_DIR);
		machine.files.set(SESSION_FILE, '{"type":"session","id":"s1"}\n');
		machine.projects = [{ cwd: "/work/alive", exists: true, sessions: [{ path: SESSION_FILE }] }];

		const report = await runPreflight(config(), { deps: depsFor(machine) });

		expect(machine.renames).toEqual([]);
		expect(checkById(report, "workspace.trash")).toBeUndefined();
		expect(checkById(report, "sessions.projects")?.title).toBe("1 project in the session tree");
	});

	it("never moves a folder that also holds a project which still exists", async () => {
		const machine = newMachine();
		machine.dirs.add("/work");
		machine.dirs.add("/work/alive");
		machine.dirs.add(SESSION_DIR);
		const aliveFile = join(SESSION_DIR, "a.jsonl");
		machine.files.set(aliveFile, '{"type":"session","id":"a"}\n');
		machine.files.set(SESSION_FILE, '{"type":"session","id":"s1"}\n');
		// One folder, two projects: pi names folders after a project, but does not promise it.
		machine.projects = [
			{ cwd: "/work/alive", exists: true, sessions: [{ path: aliveFile }] },
			{ cwd: "/work/ghost", exists: false, sessions: [{ path: SESSION_FILE }] },
		];

		const report = await runPreflight(config(), { deps: depsFor(machine) });

		expect(machine.renames).toEqual([]);
		expect(machine.files.has(aliveFile)).toBe(true);
		expect(machine.files.has(SESSION_FILE)).toBe(true);
		expect(checkById(report, "workspace.trash")?.title).toContain("left in place");
		expect(changesOf(report, "sessions_trashed")).toEqual([]);
	});
});

describe("an empty session folder", () => {
	it("is removed, because removing it deletes no transcript", async () => {
		const machine = newMachine();
		const empty = join(AGENT_DIR, "sessions", "old");
		machine.dirs.add(empty);

		const report = await runPreflight(config(), { deps: depsFor(machine) });

		expect(machine.removed).toEqual([empty]);
		expect(machine.dirs.has(empty)).toBe(false);
		expect(changesOf(report, "sessions_dir_removed")).toEqual([
			{ kind: "sessions_dir_removed", detail: "removed 1 empty session folder" },
		]);
	});

	it("leaves a folder that still holds a session, and says nothing", async () => {
		const machine = newMachine();
		machine.dirs.add(SESSION_DIR);
		machine.files.set(SESSION_FILE, '{"type":"session","id":"s1"}\n');

		const report = await runPreflight(config(), { deps: depsFor(machine) });

		expect(machine.removed).toEqual([]);
		expect(changesOf(report, "sessions_dir_removed")).toEqual([]);
	});

	it("is only counted on a dry run", async () => {
		const machine = newMachine();
		const empty = join(AGENT_DIR, "sessions", "old");
		machine.dirs.add(empty);

		const report = await runPreflight(config(), { deps: depsFor(machine), dryRun: true });

		expect(machine.removed).toEqual([]);
		expect(machine.dirs.has(empty)).toBe(true);
		expect(changesOf(report, "sessions_dir_removed")[0]?.detail).toBe("would remove 1 empty session folder");
	});
});

describe("a project that looks unmounted", () => {
	it("warns and leaves the state file alone", async () => {
		const machine = newMachine();
		machine.files.set(STATE_FILE, `${JSON.stringify({ workspaces: ["/x/y"] }, null, 2)}\n`);
		const before = textAt(machine, STATE_FILE);
		const deps = depsFor(machine);
		const writeState = vi.fn(deps.writeState);

		const report = await runPreflight(config(), { deps: { ...deps, writeState } });

		expect(report.unmounted).toEqual(["/x/y"]);
		const warned = checkById(report, "workspace.unmounted");
		expect(warned?.level).toBe("warn");
		expect(warned?.title).toContain("/x/y");
		expect(warned?.detail).toContain("nothing was changed");
		expect(changesOf(report, "workspace_pruned")).toEqual([]);
		expect(machine.renames).toEqual([]);
		expect([...machine.dirs].some((path) => path.startsWith(join(STATE_DIR, "trash")))).toBe(false);
		expect(writeState).not.toHaveBeenCalled();
		expect(textAt(machine, STATE_FILE)).toBe(before);
		expect(checkById(report, "workspaces")?.title).toBe("1 project remembered");
		expect(report.ok).toBe(true);
	});

	it("keeps its entry when another project in the same run is pruned", async () => {
		const machine = newMachine();
		machine.files.set(
			STATE_FILE,
			`${JSON.stringify(
				{ workspaces: ["/x/y", "/work/gone"], active: "/x/y", lastSession: { "/x/y": "/s/u.jsonl", "/work/gone": "/s/g.jsonl" } },
				null,
				2,
			)}\n`,
		);

		const report = await runPreflight(config(), { deps: depsFor(machine) });

		expect(report.unmounted).toEqual(["/x/y"]);
		expect(changesOf(report, "workspace_pruned").map((entry) => entry.cwd)).toEqual(["/work/gone"]);
		expect(JSON.parse(textAt(machine, STATE_FILE))).toEqual({
			workspaces: ["/x/y"],
			active: "/x/y",
			lastSession: { "/x/y": "/s/u.jsonl" },
		});
	});
});

describe("a corrupt state file", () => {
	it("sets it aside and still reports, but only reports in a dry run", async () => {
		const machine = newMachine();
		machine.files.set(STATE_FILE, "{ this is not json\n");

		const report = await runPreflight(config(), { deps: depsFor(machine) });

		const aside = `${STATE_FILE}.corrupt-${STAMP}`;
		expect(machine.renames).toEqual([{ from: STATE_FILE, to: aside }]);
		expect(textAt(machine, aside)).toBe("{ this is not json\n");
		expect(machine.files.has(STATE_FILE)).toBe(false);
		expect(checkById(report, "state.file")?.level).toBe("warn");
		expect(checkById(report, "workspaces")?.title).toBe("0 projects remembered");
		expect(changesOf(report, "state_quarantined")[0]?.detail).toContain(`moved the corrupt state file to ${aside}`);
		expect(report.ok).toBe(true);

		const untouched = newMachine();
		untouched.files.set(STATE_FILE, "{ this is not json\n");
		const before = fileTree(untouched);
		const dry = await runPreflight(config(), { deps: depsFor(untouched), dryRun: true });

		expect(fileTree(untouched)).toEqual(before);
		expect(changesOf(dry, "state_quarantined")[0]?.detail).toContain("would move the corrupt state file");
		expect(dry.ok).toBe(true);
	});
});

describe("pi's own config files", () => {
	it("reports a broken settings.json with the line and column to fix, and ignores a good one", async () => {
		const machine = newMachine();
		// The comma after the theme on line 2 is missing, so parsing stops at the port on line 3.
		machine.files.set(join(AGENT_DIR, "settings.json"), ['{', '  "theme": "dark"', '  "port": 4319', '}', ''].join("\n"));

		const report = await runPreflight(config(), { deps: depsFor(machine) });

		const broken = checkById(report, "pi.config.settings.json");
		expect(broken?.level).toBe("error");
		expect(broken?.title).toBe("settings.json is not valid JSON");
		expect(broken?.detail).toContain("(line 3, column 3)");
		expect(report.ok).toBe(false);

		const good = newMachine();
		good.files.set(join(AGENT_DIR, "settings.json"), ['{', '  "theme": "dark"', '}', ''].join("\n"));
		const clean = await runPreflight(config(), { deps: depsFor(good) });

		expect(checkById(clean, "pi.config.settings.json")).toBeUndefined();
		expect(clean.ok).toBe(true);
	});
});

describe("pi.binary", () => {
	it("is ok and names the version when the binary answers --version", async () => {
		const report = await runPreflight(config(), { deps: depsFor(newMachine()) });

		const binary = checkById(report, "pi.binary");
		expect(binary?.level).toBe("ok");
		expect(binary?.title).toBe("pi 0.5.2");
		expect(binary?.detail).toBe(PI_BIN);
		expect(report.ok).toBe(true);
	});

	it("warns, but does not fail, when the binary is there and will not answer", async () => {
		const machine = newMachine();
		machine.version = null;

		const report = await runPreflight(config(), { deps: depsFor(machine) });

		expect(checkById(report, "pi.binary")?.level).toBe("warn");
		expect(checkById(report, "pi.binary")?.title).toContain("did not answer --version");
		expect(report.ok).toBe(true);
	});

	it("is an error that fails the report when there is no runnable binary", async () => {
		const machine = newMachine();
		machine.executable.clear();

		const report = await runPreflight(config(), { deps: depsFor(machine) });

		const binary = checkById(report, "pi.binary");
		expect(binary?.level).toBe("error");
		expect(binary?.title).toContain(PI_BIN);
		expect(report.checks.filter((entry) => entry.level === "error").map((entry) => entry.id)).toEqual(["pi.binary"]);
		expect(report.ok).toBe(false);
	});
});

/** The `SyntaxError` `JSON.parse` throws for `text`. */
function parseError(text: string): unknown {
	try {
		JSON.parse(text);
	} catch (error) {
		return error;
	}
	throw new Error("expected the document to be invalid JSON");
}

describe("describeJsonError", () => {
	it("names the line and column, counted from the start of the file", () => {
		// Line 3 is `  "b": 2`; the comma after `  "a": 1` is missing.
		const shallow = ['{', '  "a": 1', '  "b": 2', '}', ''].join("\n");
		expect(describeJsonError(shallow, parseError(shallow))).toContain("(line 3, column 3)");

		// The comma after `"inner": 1` is missing on line 3, so parsing stops on line 4.
		const deep = ['{', '  "outer": {', '    "inner": 1', '    "next": 2', '  }', '}', ''].join("\n");
		expect(describeJsonError(deep, parseError(deep))).toContain("(line 4, column 5)");
	});
});

describe("atLeast", () => {
	it("compares version parts as numbers", () => {
		expect(atLeast("24.1.0", "22.18.0")).toBe(true);
		expect(atLeast("9.9.9", "22.18.0")).toBe(false);
		// The floor satisfies itself, and a smaller minor is below it whatever the major says.
		expect(atLeast("22.18.0", "22.18.0")).toBe(true);
		expect(atLeast("22.9.0", "22.18.0")).toBe(false);
	});
});
