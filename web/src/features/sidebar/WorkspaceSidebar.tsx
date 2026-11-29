import { type RefObject, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
	BlueprintConfirmModal,
	BlueprintModal,
	EngineeringScrollbar,
	SidebarMorphIcon,
	SvgIcon,
	ThemeMorphIcon,
	useLeadTip,
} from "../../primitives/index.ts";
import { useConsole } from "../../state/console-store.tsx";
import { type MenuTarget, type ProjectEntry, ProjectGroup, sessionLabel } from "./ProjectGroup.tsx";
import { DeleteProjectModal } from "./DeleteProjectModal.tsx";
import { projectEntries } from "./project-entries.ts";
import styles from "./WorkspaceSidebar.module.css";

export interface WorkspaceSidebarProps {
	searchInputRef: RefObject<HTMLInputElement | null>;
}

type MenuState = MenuTarget & { top: number; left: number };

export function WorkspaceSidebar({ searchInputRef }: WorkspaceSidebarProps) {
	const {
		state,
		setSidebarCollapsed,
		activateWorkspace,
		registerWorkspace,
		closeWorkspace,
		switchSession,
		startDraft,
		discardDraft,
		renameSession,
		deleteSession,
		stopSession,
		stopAll,
		logout,
		toggleTheme,
		togglePrecisionCursor,
		setInspectorOpen,
	} = useConsole();

	const [searchOpen, setSearchOpen] = useState(false);
	const [searchQuery, setSearchQuery] = useState("");
	const [collapsedProjects, setCollapsedProjects] = useState<Record<string, boolean>>({});
	const [menu, setMenu] = useState<MenuState | null>(null);
	const menuRef = useRef<HTMLDivElement | null>(null);
	const [renameTarget, setRenameTarget] = useState<{ cwd: string; path: string; title: string } | null>(null);
	const [deleteTarget, setDeleteTarget] = useState<{ cwd: string; path: string; title: string } | null>(null);
	/** Stopping a process is never silent: a turn may be running behind it. */
	const [stopTarget, setStopTarget] = useState<
		| { kind: "session"; path: string; title: string; busy: boolean }
		| { kind: "project"; cwd: string; name: string; live: number; busy: boolean }
		| null
	>(null);
	/** The cascade delete: which project, and the two steps it takes to confirm it. */
	const [projectDeletion, setProjectDeletion] = useState<{ cwd: string; name: string } | null>(null);
	const [stopAllOpen, setStopAllOpen] = useState(false);
	const [addOpen, setAddOpen] = useState(false);
	const [workspacePath, setWorkspacePath] = useState("");
	const [addError, setAddError] = useState<string | null>(null);

	const collapseTip = useLeadTip(state.sidebarCollapsed ? "展开会话目录" : "收起会话目录", "Ctrl+B");
	const newSessionTip = useLeadTip("新建会话（草稿，发出第一条消息才创建）");
	const addWorkspaceTip = useLeadTip("添加项目：只登记目录，不启动 pi");
	const stopAllTip = useLeadTip("停止所有 pi 进程，会话与文件保留");
	const logoutTip = useLeadTip("退出登录：清掉这个浏览器里的口令 Cookie");
	const searchTip = useLeadTip("筛选项目与会话", "Ctrl+K");
	const themeTip = useLeadTip(state.theme === "light" ? "切换暗色模式" : "切换浅色模式");
	const cursorTip = useLeadTip(state.precisionCursor ? "关闭精密准星光标" : "开启精密准星光标");
	const inspectorTip = useLeadTip("会话与上下文检视", "Ctrl+I");
	const cancelTip = useLeadTip("取消", "Esc");
	const confirmTip = useLeadTip("确认提交");

	const collapsed = state.sidebarCollapsed;
	const query = searchQuery.trim().toLowerCase();
	/** Primitive props, so a group only re-renders when its own row or menu state changed. */
	const activeCwd = state.project?.cwd ?? null;
	const activeSessionPath = state.session?.sessionFile ?? null;
	const sessionMenuPath = menu?.kind === "session" ? menu.path : null;
	/** Sessions with a pi process of their own, for the row menu and the close confirmation. */
	const liveSessions = useMemo(() => {
		const busy = new Map<string, boolean>();
		for (const workspace of state.workspaces) {
			for (const session of workspace.sessions) busy.set(session.path, session.busy);
		}
		return busy;
	}, [state.workspaces]);
	/** Every session holding a pi process, for the 全部停止 confirmation. */
	const liveSessionCount = useMemo(
		() => state.workspaces.reduce((total, workspace) => total + workspace.sessions.length, 0),
		[state.workspaces],
	);
	const sessionMenuPathOf = (entry: ProjectEntry): string | null =>
		sessionMenuPath !== null && entry.sessions.some((session) => session.path === sessionMenuPath)
			? sessionMenuPath
			: null;

	/**
	 * One row per directory: scanned sessions and live/remembered workspaces are the same
	 * project, so the rail does not list a directory twice.
	 */
	const entries = useMemo(
		() => projectEntries(state.projects, state.workspaces, state.project?.cwd ?? null),
		[state.projects, state.workspaces, state.project?.cwd],
	);

	// Filtering keeps a project whose own name or one of its sessions matches.
	const visibleEntries = useMemo(() => {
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
	}, [entries, query]);

	// Stable handlers: the tree below is memoized, so a callback that changed on every
	// delta would defeat it.
	/**
	 * ＋ asks for a draft, once: no workspace switch, no second process, no file until the
	 * first message. The project opens so the gray `新会话 · 未开始` row is visible.
	 */
	const startDraftIn = useCallback(
		(cwd: string) => {
			setCollapsedProjects((previous) => ({ ...previous, [cwd]: false }));
			// Painting a project is a read: it spawns nothing. The draft then belongs to the
			// project on screen, so the first message lands in it.
			void activateWorkspace(cwd)
				.catch(() => undefined)
				.then(() => startDraft(cwd));
		},
		[activateWorkspace, startDraft],
	);

	/** Reading another session ends the draft: a conversation that never existed is dropped. */
	const openSessionRow = useCallback(
		(cwd: string, path: string) => {
			discardDraft();
			void switchSession(cwd, path);
		},
		[discardDraft, switchSession],
	);

	useEffect(() => {
		if (!menu) return;
		const onPointerDown = (event: PointerEvent) => {
			const target = event.target as HTMLElement | null;
			if (target && (menuRef.current?.contains(target) || target.closest("[data-more-btn='true']"))) {
				return;
			}
			setMenu(null);
		};
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key !== "Escape") return;
			// An open menu closes first; the console's Esc-to-abort checks for this.
			event.preventDefault();
			setMenu(null);
		};
		window.addEventListener("pointerdown", onPointerDown);
		window.addEventListener("keydown", onKeyDown);
		return () => {
			window.removeEventListener("pointerdown", onPointerDown);
			window.removeEventListener("keydown", onKeyDown);
		};
	}, [menu]);

	const openMenuAt = useCallback((rect: DOMRect, target: MenuTarget) => {
		setMenu({
			...target,
			top: Math.min(rect.bottom + 4, window.innerHeight - 140),
			left: Math.max(8, Math.min(rect.right - 156, window.innerWidth - 172)),
		});
	}, []);

	const closeMenu = useCallback(() => setMenu(null), []);

	const isProjectExpanded = (cwd: string, sessionCount: number, isActive: boolean) => {
		if (query.length > 0) return true;
		const explicit = collapsedProjects[cwd];
		if (explicit !== undefined) return !explicit;
		return isActive || sessionCount > 0;
	};

	const toggleProject = useCallback((cwd: string, expanded: boolean) => {
		setCollapsedProjects((previous) => ({ ...previous, [cwd]: expanded }));
	}, []);

	const suggestions = state.projects.filter(
		(project) => !state.workspaces.some((workspace) => workspace.cwd === project.cwd),
	);

	const submitWorkspace = async (path: string) => {
		const trimmed = path.trim();
		if (trimmed.length === 0) return;
		try {
			// Registering only adds the row: the transcript and the process count stay as they are.
			await registerWorkspace(trimmed);
			setAddOpen(false);
			setWorkspacePath("");
			setAddError(null);
		} catch (error) {
			setAddError(error instanceof Error ? error.message : String(error));
		}
	};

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
						className="eng-icon-btn"
						onClick={() => setSidebarCollapsed(!collapsed)}
						{...collapseTip}
					>
						<SidebarMorphIcon collapsed={collapsed} size={14} />
					</button>
				</div>

				{collapsed ? (
					<div className={styles.collapsedRail}>
						<div className={styles.collapsedGroup}>
							<button
								type="button"
								className="eng-icon-btn"
								disabled={state.project === null}
								onClick={() => {
									if (state.project !== null) startDraftIn(state.project.cwd);
								}}
								{...newSessionTip}
							>
								<SvgIcon name="plus" size={14} />
							</button>
							<button
								type="button"
								className="eng-icon-btn"
								onClick={() => {
									setSidebarCollapsed(false);
									setSearchOpen(true);
								}}
								{...searchTip}
							>
								<SvgIcon name="search" size={14} />
							</button>
						</div>
						<div className={styles.collapsedGroup}>
							<button type="button" className="eng-icon-btn" onClick={toggleTheme} {...themeTip}>
								<ThemeMorphIcon dark={state.theme === "dark"} size={14} />
							</button>
							<button
								type="button"
								className="eng-icon-btn"
								onClick={() => setInspectorOpen(!state.inspectorOpen)}
								{...inspectorTip}
							>
								<SvgIcon name="drawer" size={14} />
							</button>
						</div>
					</div>
				) : (
					<>
						<div className={styles.sectionHeader}>
							<span className={styles.sectionTitle}>项目</span>
							<div className={styles.sectionBtns}>
								<button
									type="button"
									className="eng-icon-btn"
									data-active={searchOpen ? "true" : "false"}
									onClick={() => {
										setSearchOpen((open) => !open);
										window.setTimeout(() => searchInputRef.current?.focus(), 40);
									}}
									{...searchTip}
								>
									<SvgIcon name="search" size={13} />
								</button>
								<button
									type="button"
									className="eng-icon-btn"
									onClick={() => {
										setAddOpen(true);
										setAddError(null);
									}}
									{...addWorkspaceTip}
								>
									<SvgIcon name="plus" size={13} />
								</button>
							</div>
						</div>

						{searchOpen ? (
							<div className={styles.searchBar}>
								<input
									ref={searchInputRef}
									className={styles.searchInput}
									placeholder="搜索项目或会话..."
									value={searchQuery}
									onChange={(event) => setSearchQuery(event.target.value)}
								/>
								{searchQuery ? (
									<button
										type="button"
										className="eng-icon-btn"
										onClick={() => setSearchQuery("")}
										aria-label="清空搜索"
									>
										<SvgIcon name="close" size={12} />
									</button>
								) : null}
							</div>
						) : null}

						<div className={styles.treeWrap}>
							<EngineeringScrollbar>
								<div className={styles.treeList}>
									{visibleEntries.length === 0 ? (
										<span className={styles.treeEmpty}>还没有项目。用上方的 + 添加一个目录。</span>
									) : null}
									{visibleEntries.map((entry) => (
										<ProjectGroup
											key={entry.cwd}
											entry={entry}
											expanded={isProjectExpanded(
												entry.cwd,
												entry.sessions.length,
												entry.cwd === activeCwd,
											)}
											active={entry.cwd === activeCwd}
											activeSessionPath={activeSessionPath}
											flags={state.sessions}
											projectMenuOpen={menu?.kind === "project" && menu.cwd === entry.cwd}
											sessionMenuPath={sessionMenuPathOf(entry)}
											onToggle={toggleProject}
											onActivate={activateWorkspace}
											draftOpen={state.draftSession?.cwd === entry.cwd}
											onDiscardDraft={discardDraft}
											onStartSession={startDraftIn}
											onSwitchSession={openSessionRow}
											onOpenMenu={openMenuAt}
											onCloseMenu={closeMenu}
										/>
									))}
								</div>
							</EngineeringScrollbar>
						</div>

						<div className={styles.footer}>
							<div className={styles.footerRow}>
								<div className={styles.footerGroup}>
									{/* Every footer control is named: two bare glyphs read as decoration. */}
									<button
										type="button"
										className={styles.footerToggle}
										data-active={state.theme === "dark" ? "true" : "false"}
										onClick={toggleTheme}
										{...themeTip}
									>
										<ThemeMorphIcon dark={state.theme === "dark"} size={13} />
										<span className={styles.footerLabel}>主题</span>
									</button>
									<button
										type="button"
										className={styles.footerToggle}
										data-active={state.precisionCursor ? "true" : "false"}
										onClick={togglePrecisionCursor}
										{...cursorTip}
									>
										<SvgIcon name="crosshair" size={13} />
										<span className={styles.footerLabel}>光标</span>
									</button>
								</div>
								{/* Named and shaped differently from the top bar's toggle: the two
								    panels are easy to confuse when both are a bare frame glyph. */}
								<button
									type="button"
									className={styles.footerToggle}
									data-active={state.inspectorOpen ? "true" : "false"}
									onClick={() => setInspectorOpen(!state.inspectorOpen)}
									{...inspectorTip}
								>
									<span className={styles.footerLabel}>检视</span>
									<SvgIcon name={state.inspectorOpen ? "chevronRight" : "chevron"} size={11} />
								</button>
							</div>

							<div className={styles.footerRow}>
								{/* One click for every process in every project; it asks first. */}
								<button
									type="button"
									className={styles.footerStop}
									disabled={liveSessionCount === 0}
									onClick={() => setStopAllOpen(true)}
									{...stopAllTip}
								>
									<SvgIcon name="stop" size={11} />
									<span className={styles.footerLabel}>全部停止</span>
								</button>
								{state.auth.required ? (
									<button type="button" className={styles.footerToggle} onClick={() => void logout()} {...logoutTip}>
										<span className={styles.footerLabel}>退出登录</span>
									</button>
								) : null}
							</div>
						</div>
					</>
				)}
			</aside>

			{menu ? (
				<div
					ref={menuRef}
					className={styles.moreMenu}
					style={{ top: `${menu.top}px`, left: `${menu.left}px` }}
					role="menu"
				>
					{menu.kind === "project" ? (
						<>
							<button
								type="button"
								role="menuitem"
								className={styles.menuItem}
								onClick={() => {
									startDraftIn(menu.cwd);
									setMenu(null);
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
									setMenu(null);
								}}
							>
								<span>⧉ 复制工作目录路径</span>
							</button>
							{/* Two ways out of a project, both named for what they do to the files. */}
							<button
								type="button"
								role="menuitem"
								className={styles.menuItemDanger}
								disabled={!state.workspaces.some((workspace) => workspace.cwd === menu.cwd && workspace.running)}
								onClick={() => {
									const workspace = state.workspaces.find((candidate) => candidate.cwd === menu.cwd);
									setMenu(null);
									setStopTarget({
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
									setProjectDeletion({ cwd: menu.cwd, name: menu.name });
									setMenu(null);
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
									setRenameTarget({ cwd: menu.cwd, path: menu.path, title: menu.title });
									setMenu(null);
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
										setStopTarget({
											kind: "session",
											path: menu.path,
											title: menu.title,
											busy: liveSessions.get(menu.path) ?? false,
										});
										setMenu(null);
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
									setDeleteTarget({ cwd: menu.cwd, path: menu.path, title: menu.title });
									setMenu(null);
								}}
							>
								<span>✕ 删除会话…</span>
							</button>
						</>
					)}
				</div>
			) : null}

			<BlueprintModal
				open={renameTarget !== null}
				onClose={() => setRenameTarget(null)}
				title="重命名会话"
				codeTag="SESSION"
				maxWidth={420}
				footer={
					<>
						<button type="button" className="eng-icon-btn" onClick={() => setRenameTarget(null)} {...cancelTip}>
							<SvgIcon name="close" size={14} />
						</button>
						<button
							type="button"
							className="eng-icon-btn"
							data-active="true"
							onClick={() => {
								if (renameTarget && renameTarget.title.trim()) {
									void renameSession(renameTarget.cwd, renameTarget.path, renameTarget.title.trim());
									setRenameTarget(null);
								}
							}}
							{...confirmTip}
						>
							<SvgIcon name="check" size={14} />
						</button>
					</>
				}
			>
				<div className={styles.modalForm}>
					<span className="mono">会话名称会写入 session_info 条目，可随时修改</span>
					<input
						className={styles.modalInput}
						value={renameTarget?.title ?? ""}
						onChange={(event) =>
							setRenameTarget((previous) =>
								previous ? { ...previous, title: event.target.value } : null,
							)
						}
						onKeyDown={(event) => {
							if (event.key === "Enter" && renameTarget?.title.trim()) {
								void renameSession(renameTarget.cwd, renameTarget.path, renameTarget.title.trim());
								setRenameTarget(null);
							}
						}}
					/>
				</div>
			</BlueprintModal>

			<BlueprintModal
				open={addOpen}
				onClose={() => setAddOpen(false)}
				title="添加项目"
				codeTag="WORKSPACE"
				maxWidth={520}
				footer={
					<>
						<button type="button" className="eng-icon-btn" onClick={() => setAddOpen(false)} {...cancelTip}>
							<SvgIcon name="close" size={14} />
						</button>
						<button
							type="button"
							className="eng-icon-btn"
							data-active="true"
							onClick={() => void submitWorkspace(workspacePath)}
							{...confirmTip}
						>
							<SvgIcon name="check" size={14} />
						</button>
					</>
				}
			>
				<div className={styles.modalForm}>
					<span className="mono">
						只把这个目录登记到侧栏，不启动 pi 进程，也不切换转录；相对路径按桥的启动目录解析，支持 ~
					</span>
					<input
						className={styles.modalInput}
						placeholder="/home/you/projects/thing"
						value={workspacePath}
						autoFocus
						onChange={(event) => setWorkspacePath(event.target.value)}
						onKeyDown={(event) => {
							if (event.key === "Enter") void submitWorkspace(workspacePath);
						}}
					/>
					{addError ? <span className={styles.modalError}>{addError}</span> : null}
					{suggestions.length > 0 ? (
						<div className={styles.suggestList}>
							<span className="mono">已有会话的项目</span>
							{suggestions.map((project) => (
								<button
									key={project.cwd}
									type="button"
									className={styles.suggestItem}
									title={project.exists ? project.cwd : `${project.cwd} 已不存在`}
									disabled={!project.exists}
									onClick={() => void submitWorkspace(project.cwd)}
								>
									<span className={styles.suggestName}>{project.name}</span>
									<span className={styles.suggestPath}>{project.cwd}</span>
									{project.exists ? null : <span className={styles.suggestStale}>目录已不存在</span>}
								</button>
							))}
						</div>
					) : null}
				</div>
			</BlueprintModal>

			<BlueprintConfirmModal
				open={stopTarget !== null}
				title={stopTarget?.kind === "project" ? "关闭项目确认" : "停止会话确认"}
				message={
					stopTarget === null
						? ""
						: stopTarget.kind === "project"
							? `会结束这个目录下 ${stopTarget.live} 个 pi 进程${stopTarget.busy ? "，其中有回合正在运行" : ""}。会话文件保留，随时可以重开。`
							: stopTarget.busy
								? "这个会话正在运行，停止会中断当前回合。会话文件保留，随时可以重开。"
								: "会话文件保留，下次点开时会重新启动 pi。"
				}
				targetDetail={stopTarget === null ? undefined : "name" in stopTarget ? stopTarget.name : stopTarget.title}
				confirmLabel="停止进程"
				onCancel={() => setStopTarget(null)}
				onConfirm={() => {
					if (stopTarget?.kind === "session") void stopSession(stopTarget.path);
					if (stopTarget?.kind === "project") void closeWorkspace(stopTarget.cwd);
					setStopTarget(null);
				}}
			/>

			<BlueprintConfirmModal
				open={deleteTarget !== null}
				title="删除会话确认"
				message="删除会移除本地 .jsonl 会话文件，无法恢复；如果它有 pi 进程，会先停掉。"
				targetDetail={deleteTarget?.title}
				confirmLabel="删除会话"
				onCancel={() => setDeleteTarget(null)}
				onConfirm={() => {
					if (deleteTarget) void deleteSession(deleteTarget.cwd, deleteTarget.path);
					setDeleteTarget(null);
				}}
			/>

			<BlueprintConfirmModal
				open={stopAllOpen}
				title="全部停止"
				message={`将停止 ${liveSessionCount} 个 pi 进程，会话与文件全部保留。正在运行的回合会被打断。`}
				confirmLabel="全部停止"
				onCancel={() => setStopAllOpen(false)}
				onConfirm={() => {
					setStopAllOpen(false);
					void stopAll();
				}}
			/>

			<DeleteProjectModal
				key={projectDeletion?.cwd ?? "closed"}
				target={projectDeletion}
				onClose={() => setProjectDeletion(null)}
			/>
		</>
	);
}
