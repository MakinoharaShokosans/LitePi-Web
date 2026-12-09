/**
 * What the rail shows: which project rows survive the filter, which groups are open, which
 * row a menu belongs to, and where an open menu lands.
 *
 * Pure, so the tree's shape can be checked without a renderer, and so the shell keeps the
 * state while these functions own the rules.
 */

import type { ProjectSessions, WorkspaceInfo } from "../../../api/types.ts";
import { sessionLabel } from "../../../state/model/labels.ts";
import type { ProjectEntry } from "./ProjectGroup.tsx";

/**
 * Sessions with a pi process of their own, keyed by path. A row menu offers to stop one only
 * when it is live, and the confirmation has to say whether a turn is running behind it.
 */
export function liveSessionMap(workspaces: WorkspaceInfo[]): Map<string, boolean> {
	const busy = new Map<string, boolean>();
	for (const workspace of workspaces) {
		for (const session of workspace.sessions) busy.set(session.path, session.busy);
	}
	return busy;
}

/** Only the group that owns the session whose menu is open may show that menu. */
export function sessionMenuPathOf(entry: ProjectEntry, menuPath: string | null): string | null {
	if (menuPath === null) return null;
	return entry.sessions.some((session) => session.path === menuPath) ? menuPath : null;
}

/**
 * Filtering keeps a project whose own name or one of its sessions matches, and then shows
 * only the matching sessions of that project.
 */
export function filterEntries(entries: ProjectEntry[], query: string): ProjectEntry[] {
	if (query.length === 0) return entries;
	return entries.flatMap((entry) => {
		const projectMatches = entry.name.toLowerCase().includes(query);
		const sessions = projectMatches
			? entry.sessions
			: entry.sessions.filter(
					(session) =>
						sessionLabel(session).toLowerCase().includes(query) ||
						session.preview.toLowerCase().includes(query),
				);
		if (!projectMatches && sessions.length === 0) return [];
		return [{ ...entry, sessions }];
	});
}

/**
 * A group is open while the filter is on — a match has to be reachable — when the user said
 * so, or by default when it holds the painted workspace or any session at all.
 */
export function isProjectExpanded(
	entry: ProjectEntry,
	activeCwd: string | null,
	query: string,
	collapsed: Record<string, boolean>,
): boolean {
	if (query.length > 0) return true;
	const explicit = collapsed[entry.cwd];
	if (explicit !== undefined) return !explicit;
	return entry.cwd === activeCwd || entry.sessions.length > 0;
}

/** The row menu is 156px wide and about 140px tall: keep it inside the viewport at both edges. */
export function menuPlacement(rect: DOMRect): { top: number; left: number } {
	return {
		top: Math.min(rect.bottom + 4, window.innerHeight - 140),
		left: Math.max(8, Math.min(rect.right - 156, window.innerWidth - 172)),
	};
}

/** Directories with sessions but no registered workspace: 添加项目 lists them as a shortcut. */
export function workspaceSuggestions(
	projects: ProjectSessions[],
	workspaces: WorkspaceInfo[],
): ProjectSessions[] {
	return projects.filter((project) => !workspaces.some((workspace) => workspace.cwd === project.cwd));
}
