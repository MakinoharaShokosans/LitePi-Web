/**
 * The demo's workspace tabs: the list the console opens with and the transition each
 * workspace method applies to it.
 */

import type { WorkspaceInfo } from "../types.ts";

/** The directory the demo opens on. */
export const DEMO_CWD = "/home/dev/litepi-web";

const DEMO_WORKSPACES: WorkspaceInfo[] = [
	{ cwd: "/home/dev/litepi-web", name: "litepi-web", busy: false, running: true, sessions: [] },
	{ cwd: "/home/dev/chord", name: "chord", busy: false, running: false, sessions: [] },
];

/** The last path segment names a directory's tab. */
export function workspaceName(cwd: string): string {
	return cwd.split("/").filter(Boolean).at(-1) ?? cwd;
}

/** The demo's open tabs: in-memory only, and every edit answers with the new list. */
export class DemoWorkspaces {
	private list: WorkspaceInfo[] = DEMO_WORKSPACES;

	all(): WorkspaceInfo[] {
		return this.list;
	}

	/** Opening or registering a directory moves its tab to the end of the list. */
	opened(cwd: string, running: boolean): WorkspaceInfo[] {
		this.list = [
			...this.list.filter((workspace) => workspace.cwd !== cwd),
			{ cwd, name: workspaceName(cwd), busy: false, running, sessions: [] },
		];
		return this.list;
	}

	closed(cwd: string): WorkspaceInfo[] {
		this.list = this.list.map((workspace) =>
			workspace.cwd === cwd ? { ...workspace, running: false, busy: false } : workspace,
		);
		return this.list;
	}

	forgotten(cwd: string): WorkspaceInfo[] {
		this.list = this.list.filter((workspace) => workspace.cwd !== cwd);
		return this.list;
	}

	/** `stopAll`: every tab loses its process and its session list. */
	stopped(): WorkspaceInfo[] {
		this.list = this.list.map((workspace) => ({ ...workspace, running: false, busy: false, sessions: [] }));
		return this.list;
	}

	/** `stopSession`: the demo has no processes, so stopping one only clears its busy mark. */
	idle(): WorkspaceInfo[] {
		this.list = this.list.map((workspace) => ({ ...workspace, busy: false }));
		return this.list;
	}
}
