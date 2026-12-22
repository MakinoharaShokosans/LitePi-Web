/**
 * The rail's shell: which project groups are closed, what the filter says, and where each of
 * them is drawn. The row menu and the five confirmations float above the tree from
 * `dialogs/SidebarOverlays`; the rules behind the grouping live in `sidebar-selection.ts`.
 */

import { type RefObject, useCallback, useMemo, useState } from "react";
import { SidebarMorphIcon, SvgIcon, useLeadTip } from "../../primitives/index.ts";
import { useConsole } from "../../state/console-store.tsx";
import { SidebarFooter } from "./chrome/SidebarFooter.tsx";
import { SidebarSearch } from "./chrome/SidebarSearch.tsx";
import { SidebarOverlays } from "./dialogs/SidebarOverlays.tsx";
import { useSidebarDialogs } from "./dialogs/use-sidebar-dialogs.ts";
import { SidebarTree } from "./tree/SidebarTree.tsx";
import { projectEntries } from "./tree/project-entries.ts";
import { filterEntries, liveSessionMap } from "./tree/sidebar-selection.ts";
import styles from "./WorkspaceSidebar.module.css";

export interface WorkspaceSidebarProps {
	searchInputRef: RefObject<HTMLInputElement | null>;
}

export function WorkspaceSidebar({ searchInputRef }: WorkspaceSidebarProps) {
	const { state, setSidebarCollapsed, switchSession, newSession, setSettingsOpen } = useConsole();

	const [searchOpen, setSearchOpen] = useState(false);
	const [searchQuery, setSearchQuery] = useState("");
	const [collapsedProjects, setCollapsedProjects] = useState<Record<string, boolean>>({});
	/** The row menu and the five confirmations: placed here, owned by the hook. */
	const dialogs = useSidebarDialogs();

	const collapseTip = useLeadTip(state.sidebarCollapsed ? "展开会话目录" : "收起会话目录", "Ctrl+B");
	const newSessionTip = useLeadTip("新建会话：立刻启动 pi，未发消息也能先选模型", "Ctrl+N", "从一张白纸开始，先给它挑个模型。");
	const searchTip = useLeadTip("筛选项目与会话", "Ctrl+K", "记得名字的一角，就能找回那段对话。");
	const settingsTip = useLeadTip("设置：技能、MCP、API 端点、外观与账户", "Ctrl+,");

	const collapsed = state.sidebarCollapsed;
	const query = searchQuery.trim().toLowerCase();
	/** Primitive props, so a group only re-renders when its own row or menu state changed. */
	const activeCwd = state.project?.cwd ?? null;
	const activeSessionPath = state.session?.sessionFile ?? null;
	/** Sessions with a pi process of their own, for the row menu and the close confirmation. */
	const liveSessions = useMemo(() => liveSessionMap(state.workspaces), [state.workspaces]);

	/**
	 * One row per directory: scanned sessions and live/remembered workspaces are the same
	 * project, so the rail does not list a directory twice.
	 */
	const entries = useMemo(
		() => projectEntries(state.projects, state.workspaces),
		[state.projects, state.workspaces],
	);
	const visibleEntries = useMemo(() => filterEntries(entries, query), [entries, query]);

	// Stable handlers: the tree below is memoized, so a callback that changed on every
	// delta would defeat it.
	/**
	 * ＋ starts the conversation at once: pi runs before the first message, so the model and
	 * reasoning menus work from the first second. The project opens so its row is visible.
	 */
	const newSessionIn = useCallback(
		(cwd: string) => {
			setCollapsedProjects((previous) => ({ ...previous, [cwd]: false }));
			void newSession(cwd);
		},
		[newSession],
	);

	const openSessionRow = useCallback(
		(cwd: string, path: string) => void switchSession(cwd, path),
		[switchSession],
	);

	const toggleProject = useCallback((cwd: string, expanded: boolean) => {
		setCollapsedProjects((previous) => ({ ...previous, [cwd]: expanded }));
	}, []);

	const toggleSearch = useCallback(() => {
		setSearchOpen((open) => !open);
		window.setTimeout(() => searchInputRef.current?.focus(), 40);
	}, [searchInputRef]);

	return (
		<>
			{!collapsed ? (
				<button
					type="button"
					className={styles.mobileBackdrop}
					data-open="true"
					onClick={() => setSidebarCollapsed(true)}
					aria-label="关闭侧边栏"
				/>
			) : null}

			<aside className={styles.rail} data-collapsed={collapsed ? "true" : "false"}>
				<div className={styles.topBar}>
					{!collapsed ? (
						<div className={styles.brand}>
							<span className={styles.brandText}>LitePi</span>
							<span className={styles.brandMeta}>ENGINEERING</span>
						</div>
					) : null}
					<button
						type="button"
						className={styles.iconBtn}
						onClick={() => setSidebarCollapsed(!collapsed)}
						{...collapseTip}
					>
						<SidebarMorphIcon collapsed={collapsed} size={18} />
					</button>
				</div>

				{collapsed ? (
					<div className={styles.collapsedRail}>
						<div className={styles.collapsedGroup}>
							<button
								type="button"
								className={styles.iconBtn}
								disabled={state.project === null}
								onClick={() => {
									if (state.project !== null) newSessionIn(state.project.cwd);
								}}
								{...newSessionTip}
							>
								<SvgIcon name="plus" size={18} />
							</button>
							<button
								type="button"
								className={styles.iconBtn}
								onClick={() => {
									setSidebarCollapsed(false);
									setSearchOpen(true);
								}}
								{...searchTip}
							>
								<SvgIcon name="search" size={18} />
							</button>
						</div>
						<div className={styles.collapsedGroup}>
							<button
								type="button"
								className={styles.iconBtn}
								onClick={() => setSettingsOpen(true)}
								{...settingsTip}
							>
								<SvgIcon name="settings" size={18} />
							</button>
						</div>
					</div>
				) : (
					<>
						<SidebarSearch
							searchInputRef={searchInputRef}
							searchOpen={searchOpen}
							value={searchQuery}
							onToggle={toggleSearch}
							onQuery={setSearchQuery}
							onAdd={dialogs.openAdd}
						/>
						<SidebarTree
							entries={visibleEntries}
							query={query}
							activeCwd={activeCwd}
							activeSessionPath={activeSessionPath}
							collapsed={collapsedProjects}
							menu={dialogs.menu}
							flags={state.sessions}
							onToggle={toggleProject}
							onStartSession={newSessionIn}
							onSwitchSession={openSessionRow}
							onOpenMenu={dialogs.openMenu}
							onCloseMenu={dialogs.closeMenu}
						/>
						<SidebarFooter configStale={state.configStale} onOpenSettings={() => setSettingsOpen(true)} />
					</>
				)}
			</aside>

			<SidebarOverlays
				dialogs={dialogs}
				workspaces={state.workspaces}
				liveSessions={liveSessions}
				onStartSession={newSessionIn}
			/>
		</>
	);
}
