/**
 * The questions the rail puts to the operator: which row's menu is open, and which of the five
 * confirmations is on screen — and what it was opened for.
 *
 * These were six `useState`s inside `WorkspaceSidebar`, sitting next to the filter box and the
 * map of collapsed groups with nothing but proximity in common. They are one subject, so they
 * move together, and the component keeps the tree. Every setter here takes the thing it acts on
 * rather than reading it from a closure, so a dialog can be opened from a menu that is about to
 * close.
 */

import { useCallback, useState } from "react";
import type { OpenMenu } from "../chrome/SidebarMenus.tsx";
import { menuPlacement } from "../tree/sidebar-selection.ts";
import type { MenuTarget } from "../tree/ProjectGroup.tsx";
import type { DeleteProjectTarget } from "./DeleteProjectModal.tsx";
import type { SessionDialogTarget, StopTarget } from "./SidebarDialogs.tsx";

export interface SidebarDialogs {
	/** The row menu, with the viewport coordinates it asks to be placed at. */
	menu: OpenMenu | null;
	rename: SessionDialogTarget | null;
	remove: SessionDialogTarget | null;
	stop: StopTarget | null;
	/** The cascade delete: which project, and the two steps it takes to confirm it. */
	removeProject: DeleteProjectTarget | null;
	addOpen: boolean;

	openMenu: (rect: DOMRect, target: MenuTarget) => void;
	closeMenu: () => void;
	/** Keeps the dialog open while the operator types: Enter and ✎ submit the same value. */
	renameTitle: (title: string) => void;
	openRename: (target: SessionDialogTarget) => void;
	closeRename: () => void;
	openDelete: (target: SessionDialogTarget) => void;
	closeDelete: () => void;
	openStop: (target: StopTarget) => void;
	closeStop: () => void;
	openDeleteProject: (target: DeleteProjectTarget) => void;
	closeDeleteProject: () => void;
	openAdd: () => void;
	closeAdd: () => void;
}

export function useSidebarDialogs(): SidebarDialogs {
	const [menu, setMenu] = useState<OpenMenu | null>(null);
	const [rename, setRename] = useState<SessionDialogTarget | null>(null);
	const [remove, setRemove] = useState<SessionDialogTarget | null>(null);
	const [stop, setStop] = useState<StopTarget | null>(null);
	const [removeProject, setRemoveProject] = useState<DeleteProjectTarget | null>(null);
	const [addOpen, setAddOpen] = useState(false);

	const openMenu = useCallback((rect: DOMRect, target: MenuTarget) => {
		setMenu({ ...target, ...menuPlacement(rect) });
	}, []);

	return {
		menu,
		rename,
		remove,
		stop,
		removeProject,
		addOpen,
		openMenu,
		closeMenu: useCallback(() => setMenu(null), []),
		renameTitle: useCallback((title: string) => {
			setRename((previous) => (previous === null ? null : { ...previous, title }));
		}, []),
		openRename: useCallback((target: SessionDialogTarget) => setRename(target), []),
		closeRename: useCallback(() => setRename(null), []),
		openDelete: useCallback((target: SessionDialogTarget) => setRemove(target), []),
		closeDelete: useCallback(() => setRemove(null), []),
		openStop: useCallback((target: StopTarget) => setStop(target), []),
		closeStop: useCallback(() => setStop(null), []),
		openDeleteProject: useCallback((target: DeleteProjectTarget) => setRemoveProject(target), []),
		closeDeleteProject: useCallback(() => setRemoveProject(null), []),
		openAdd: useCallback(() => setAddOpen(true), []),
		closeAdd: useCallback(() => setAddOpen(false), []),
	};
}
