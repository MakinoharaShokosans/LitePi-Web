/**
 * Everything the rail draws over itself: the row menu and the five confirmations behind it.
 *
 * They are stacked here rather than in `WorkspaceSidebar` because they are all answers to the
 * same kind of question, and because a menu that opens a dialog has to survive being closed —
 * one component means the hand-off is a state change, not a re-render race. The tree stays in
 * the sidebar; this is what floats above it.
 */

import type { WorkspaceInfo } from "../../../api/types.ts";
import { SidebarMenus } from "../chrome/SidebarMenus.tsx";
import { DeleteProjectModal } from "./DeleteProjectModal.tsx";
import { AddProjectModal, DeleteSessionModal, RenameSessionModal, StopProcessModal } from "./SidebarDialogs.tsx";
import type { SidebarDialogs } from "./use-sidebar-dialogs.ts";

export interface SidebarOverlaysProps {
	dialogs: SidebarDialogs;
	/** Read by the row menu for a project's live count, and by the stop dialog it opens. */
	workspaces: WorkspaceInfo[];
	/** Sessions with a pi process, and whether that process is mid-turn. */
	liveSessions: Map<string, boolean>;
	onStartSession: (cwd: string) => void;
}

export function SidebarOverlays({ dialogs, workspaces, liveSessions, onStartSession }: SidebarOverlaysProps) {
	const { menu } = dialogs;
	return (
		<>
			{menu ? (
				<SidebarMenus
					menu={menu}
					workspaces={workspaces}
					liveSessions={liveSessions}
					onClose={dialogs.closeMenu}
					onStartSession={onStartSession}
					onRenameSession={dialogs.openRename}
					onDeleteSession={dialogs.openDelete}
					onStop={dialogs.openStop}
					onDeleteProject={dialogs.openDeleteProject}
				/>
			) : null}

			<RenameSessionModal target={dialogs.rename} onTitle={dialogs.renameTitle} onClose={dialogs.closeRename} />
			<AddProjectModal open={dialogs.addOpen} onClose={dialogs.closeAdd} />
			<StopProcessModal target={dialogs.stop} onClose={dialogs.closeStop} />
			<DeleteSessionModal target={dialogs.remove} onClose={dialogs.closeDelete} />

			<DeleteProjectModal
				key={dialogs.removeProject?.cwd ?? "closed"}
				target={dialogs.removeProject}
				onClose={dialogs.closeDeleteProject}
			/>
		</>
	);
}
