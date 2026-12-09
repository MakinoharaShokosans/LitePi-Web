/**
 * The pointer menu a row's "more" button opens. It is placed in the viewport rather than in
 * the row, because the rail's scroll container would clip it.
 *
 * Project rows offer the directory's actions, session rows the session's own. The component
 * only exists while a menu is open, so it owns the listeners that dismiss it — and the focus:
 * a `role="menu"` that never receives focus is a menu a keyboard cannot reach, and closing it
 * has to hand focus back to the button that opened it.
 */

import { useEffect, useRef } from "react";
import type { WorkspaceInfo } from "../../../api/types.ts";
import type { DeleteProjectTarget } from "../dialogs/DeleteProjectModal.tsx";
import type { MenuTarget } from "../tree/ProjectGroup.tsx";
import type { SessionDialogTarget, StopTarget } from "../dialogs/SidebarDialogs.tsx";
import styles from "./SidebarMenus.module.css";

/** Where an open menu sits: its target, plus the viewport point it was placed at. */
export type OpenMenu = MenuTarget & { top: number; left: number };

export interface SidebarMenusProps {
	menu: OpenMenu;
	/** Read for the project's live process count and its busy flag, which the stop dialog states. */
	workspaces: WorkspaceInfo[];
	/** Sessions with a pi process, and whether that process is mid-turn. */
	liveSessions: Map<string, boolean>;
	onClose: () => void;
	onStartSession: (cwd: string) => void;
	onRenameSession: (target: SessionDialogTarget) => void;
	onDeleteSession: (target: SessionDialogTarget) => void;
	onStop: (target: StopTarget) => void;
	onDeleteProject: (target: DeleteProjectTarget) => void;
}

export function SidebarMenus({
	menu,
	workspaces,
	liveSessions,
	onClose,
	onStartSession,
	onRenameSession,
	onDeleteSession,
	onStop,
	onDeleteProject,
}: SidebarMenusProps) {
	const menuRef = useRef<HTMLDivElement | null>(null);

	// Focus moves into the menu on open and back out on close. The trigger is found by the
	// attribute the row's "more" button carries, since the menu is portalled out of the row.
	useEffect(() => {
		const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
		menuRef.current?.querySelector<HTMLElement>("[role='menuitem']:not(:disabled)")?.focus();
		return () => {
			if (opener?.isConnected === true) opener.focus();
		};
	}, []);

	// Arrow keys walk the menu items, Home and End go to the ends: the pattern a `role="menu"`
	// promises. Without this the items are reachable only by Tab, which leaves the menu open.
	const onMenuKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
		if (event.key !== "ArrowDown" && event.key !== "ArrowUp" && event.key !== "Home" && event.key !== "End") return;
		event.preventDefault();
		const items = [...(menuRef.current?.querySelectorAll<HTMLElement>("[role='menuitem']:not(:disabled)") ?? [])];
		if (items.length === 0) return;
		const current = items.indexOf(document.activeElement as HTMLElement);
		const step = event.key === "ArrowUp" ? -1 : 1;
		const next =
			event.key === "Home"
				? 0
				: event.key === "End"
					? items.length - 1
					: (current + step + items.length) % items.length;
		items[next]?.focus();
	};

	useEffect(() => {
		const onPointerDown = (event: PointerEvent) => {
			const target = event.target as HTMLElement | null;
			if (target && (menuRef.current?.contains(target) || target.closest("[data-more-btn='true']"))) {
				return;
			}
			onClose();
		};
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key !== "Escape") return;
			// An open menu closes first; the console's Esc-to-abort checks for this.
			event.preventDefault();
			onClose();
		};
		window.addEventListener("pointerdown", onPointerDown);
		window.addEventListener("keydown", onKeyDown);
		return () => {
			window.removeEventListener("pointerdown", onPointerDown);
			window.removeEventListener("keydown", onKeyDown);
		};
	}, [onClose]);

	return (
		<div
			ref={menuRef}
			className={styles.moreMenu}
			style={{ top: `${menu.top}px`, left: `${menu.left}px` }}
			role="menu"
			onKeyDown={onMenuKeyDown}
		>
			{menu.kind === "project" ? (
				<>
					<button
						type="button"
						role="menuitem"
						className={styles.menuItem}
						onClick={() => {
							onStartSession(menu.cwd);
							onClose();
						}}
					>
						<span>+ 在此新建会话</span>
					</button>
					<button
						type="button"
						role="menuitem"
						className={styles.menuItem}
						onClick={() => {
							void navigator.clipboard?.writeText(menu.cwd).catch(() => {});
							onClose();
						}}
					>
						<span>⧉ 复制工作目录路径</span>
					</button>
					{/* Two ways out of a project, both named for what they do to the files. */}
					<button
						type="button"
						role="menuitem"
						className={styles.menuItemDanger}
						disabled={!workspaces.some((workspace) => workspace.cwd === menu.cwd && workspace.running)}
						onClick={() => {
							const workspace = workspaces.find((candidate) => candidate.cwd === menu.cwd);
							onClose();
							onStop({
								kind: "project",
								cwd: menu.cwd,
								name: menu.name,
								live: workspace?.sessions.length ?? 0,
								busy: workspace?.busy ?? false,
							});
						}}
					>
						<span>■ 关闭项目进程</span>
					</button>
					<button
						type="button"
						role="menuitem"
						className={styles.menuItemDanger}
						onClick={() => {
							onDeleteProject({ cwd: menu.cwd, name: menu.name });
							onClose();
						}}
					>
						<span>✕ 删除项目…</span>
					</button>
				</>
			) : (
				<>
					<button
						type="button"
						role="menuitem"
						className={styles.menuItem}
						onClick={() => {
							onRenameSession({ cwd: menu.cwd, path: menu.path, title: menu.title });
							onClose();
						}}
					>
						<span>✎ 重命名会话</span>
					</button>
					{liveSessions.has(menu.path) ? (
						<button
							type="button"
							role="menuitem"
							className={styles.menuItemDanger}
							onClick={() => {
								onStop({
									kind: "session",
									path: menu.path,
									title: menu.title,
									busy: liveSessions.get(menu.path) ?? false,
								});
								onClose();
							}}
						>
							<span>■ 停止会话进程</span>
						</button>
					) : null}
					<button
						type="button"
						role="menuitem"
						className={styles.menuItemDanger}
						onClick={() => {
							onDeleteSession({ cwd: menu.cwd, path: menu.path, title: menu.title });
							onClose();
						}}
					>
						<span>✕ 删除会话…</span>
					</button>
				</>
			)}
		</div>
	);
}
