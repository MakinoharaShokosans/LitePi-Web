/**
 * The scrolling part of the rail: one group per directory, inside the rail's own scroll
 * container, plus the hint that says the list is empty rather than still loading.
 */

import { EngineeringScrollbar } from "../../../primitives/index.ts";
import type { SessionFlag } from "../../../state/console-store.tsx";
import { type MenuTarget, ProjectGroup, type ProjectEntry } from "./ProjectGroup.tsx";
import styles from "./SidebarTree.module.css";
import { isProjectExpanded, sessionMenuPathOf } from "./sidebar-selection.ts";
import shellStyles from "../WorkspaceSidebar.module.css";

export interface SidebarTreeProps {
	/** Rows after the filter: a project survives when its name or one of its sessions matches. */
	entries: ProjectEntry[];
	/** The filter text, lowercased and trimmed; a match opens every group so it is reachable. */
	query: string;
	activeCwd: string | null;
	activeSessionPath: string | null;
	/** Groups the user closed, keyed by cwd; absent means the default rule decides. */
	collapsed: Record<string, boolean>;
	/** The row menu that is open: it belongs to exactly one project row or session row. */
	menu: MenuTarget | null;
	/** Background run state per session path; stable while only the transcript changes. */
	flags: Record<string, SessionFlag>;
	onToggle: (cwd: string, expanded: boolean) => void;
	onActivate: (cwd: string) => void;
	onStartSession: (cwd: string) => void;
	onSwitchSession: (cwd: string, path: string) => void;
	onOpenMenu: (rect: DOMRect, target: MenuTarget) => void;
	onCloseMenu: () => void;
}

export function SidebarTree({
	entries,
	query,
	activeCwd,
	activeSessionPath,
	collapsed,
	menu,
	flags,
	onToggle,
	onActivate,
	onStartSession,
	onSwitchSession,
	onOpenMenu,
	onCloseMenu,
}: SidebarTreeProps) {
	return (
		<div className={shellStyles.treeWrap}>
			<EngineeringScrollbar>
				<div className={styles.treeList}>
					{entries.length === 0 ? (
						<span className={styles.treeEmpty}>还没有项目。用上方的 + 添加一个目录。</span>
					) : null}
					{entries.map((entry) => (
						<ProjectGroup
							key={entry.cwd}
							entry={entry}
							expanded={isProjectExpanded(entry, activeCwd, query, collapsed)}
							active={entry.cwd === activeCwd}
							activeSessionPath={activeSessionPath}
							flags={flags}
							projectMenuOpen={menu?.kind === "project" && menu.cwd === entry.cwd}
							sessionMenuPath={sessionMenuPathOf(entry, menu?.kind === "session" ? menu.path : null)}
							onToggle={onToggle}
							onActivate={onActivate}
							onStartSession={onStartSession}
							onSwitchSession={onSwitchSession}
							onOpenMenu={onOpenMenu}
							onCloseMenu={onCloseMenu}
						/>
					))}
				</div>
			</EngineeringScrollbar>
		</div>
	);
}
