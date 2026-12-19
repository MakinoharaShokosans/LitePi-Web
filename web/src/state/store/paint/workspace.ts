/**
 * The workspace half of the paint commands: which directories the bridge carries, and what
 * opening, closing, forgetting or deleting one does to the console.
 *
 * A workspace command either repaints (opening one) or only rewrites the list (closing,
 * forgetting, registering), so it is the smallest of the three sets — and the one that used to
 * be least visible, buried after nine session commands in the same object literal.
 */

import { lastSessionOf } from "../../model/queue.ts";
import type { ConsoleActions } from "../../console-store.tsx";
import type { ConnectionPaint } from "./connection.ts";
import { type PaintWiring, type SessionPaint } from "./session.ts";

export interface WorkspacePaint {
	readonly commands: Pick<
		ConsoleActions,
		| "activateWorkspace"
		| "openWorkspace"
		| "closeWorkspace"
		| "forgetWorkspace"
		| "registerWorkspace"
		| "deleteProject"
		| "stopAll"
	>;
}

/** Builds the workspace commands; a repaint of one needs a session, a reload needs the bridge. */
export function createWorkspacePaint(
	{ client, dispatch, state: stateRef }: PaintWiring,
	{ discardEmptySession }: SessionPaint,
	{ reloadFromBridge }: ConnectionPaint,
): WorkspacePaint {
	const commands: WorkspacePaint["commands"] = {
		// --- workspace lifecycle (#4, #7, #23) ---
		activateWorkspace: async (cwd) => {
			if (stateRef.current.project?.cwd === cwd) return;
			await discardEmptySession();
			client.setWorkspace(cwd);
			// Back to the session this workspace was last painted at, when it still exists:
			// a background turn should not be found by opening whatever is newest.
			client.setSession(lastSessionOf(cwd, stateRef.current.projects, stateRef.current.workspaces));
			// Choosing a project chooses a conversation to *read*. It does not start one: pi is
			// started by the click that asks a conversation to work, not by the one that asks
			// what it says. Same for `openWorkspace` below, for a login and for the first load.
			const payload = await client.bootstrap();
			dispatch({ type: "hydrate", payload });
		},
		openWorkspace: async (path) => {
			await discardEmptySession();
			const payload = await client.openWorkspace(path);
			client.setWorkspace(payload.project.cwd);
			dispatch({ type: "hydrate", payload });
		},
		closeWorkspace: async (cwd) => {
			const workspaces = await client.closeWorkspace(cwd);
			dispatch({ type: "set_workspaces", workspaces });
		},
		forgetWorkspace: async (cwd) => {
			const workspaces = await client.forgetWorkspace(cwd);
			dispatch({ type: "set_workspaces", workspaces });
		},
		registerWorkspace: async (path) => {
			const workspaces = await client.registerWorkspace(path);
			dispatch({ type: "set_workspaces", workspaces });
		},
		deleteProject: async (cwd) => {
			const result = await client.deleteWorkspace(cwd);
			dispatch({ type: "set_workspaces", workspaces: result.workspaces });
			dispatch({ type: "set_projects", projects: result.projects });
			if (stateRef.current.project?.cwd === cwd) await reloadFromBridge();
		},
		stopAll: async () => {
			const workspaces = await client.stopAll();
			dispatch({ type: "set_workspaces", workspaces });
			dispatch({ type: "set_process", process: "stopped" });
			dispatch({ type: "set_stop_feedback", text: "全部 pi 进程已停止 · 会话与文件保留" });
		},
	};

	return { commands };
}
