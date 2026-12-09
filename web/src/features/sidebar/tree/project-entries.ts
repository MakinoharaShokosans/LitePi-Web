/**
 * The sidebar's row list: scanned projects and live processes folded into one entry per
 * directory, so the rail never lists a directory twice and never hides a running session.
 */

import type { ProjectSessions, WorkspaceInfo } from "../../../api/types.ts";
import type { ProjectEntry } from "./ProjectGroup.tsx";

/**
 * One entry per working directory, sessions newest first, the painted workspace on top.
 *
 * A session has no `.jsonl` until its first message, so a process with no file would
 * otherwise be invisible: it is still running, still spending, and cannot be reached or
 * stopped from the rail. Those get a synthetic row dated from the process start.
 */
export function projectEntries(
	projects: ProjectSessions[],
	workspaces: WorkspaceInfo[],
	activeCwd: string | null,
): ProjectEntry[] {
	const byCwd = new Map<string, ProjectEntry>();
	for (const project of projects) {
		byCwd.set(project.cwd, { ...project, running: false, busy: false, live: 0 });
	}
	for (const workspace of workspaces) {
		let entry = byCwd.get(workspace.cwd);
		if (entry === undefined) {
			entry = {
				cwd: workspace.cwd,
				name: workspace.name,
				exists: true,
				sessions: [],
				running: workspace.running,
				busy: workspace.busy,
				live: 0,
			};
			byCwd.set(workspace.cwd, entry);
		}
		entry.running = workspace.running;
		entry.busy = workspace.busy;
		entry.live = workspace.sessions.length;
		const unseen = workspace.sessions.filter(
			(session) => !entry.sessions.some((listed) => listed.path === session.path),
		);
		for (const session of unseen) {
			entry.sessions.push({
				path: session.path,
				id: "",
				cwd: workspace.cwd,
				preview: "",
				messageCount: 0,
				updatedAt: new Date(session.startedAt).toISOString(),
			});
		}
	}
	const ordered = [...byCwd.values()];
	for (const entry of ordered) {
		entry.sessions.sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
	}
	return ordered.sort(
		(left, right) => Number(right.cwd === activeCwd) - Number(left.cwd === activeCwd),
	);
}
