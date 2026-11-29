/**
 * One project row in the sidebar tree and the session rows under it. Memoized: a
 * streaming turn replaces the transcript, not the project list, so every project outside
 * the painted one keeps the same props and skips re-rendering on each delta.
 */

import { memo } from "react";
import type { ProjectSessions, SessionSummary } from "../../api/types.ts";
import { SvgIcon } from "../../primitives/index.ts";
import type { SessionFlag } from "../../state/console-store.tsx";
import styles from "./WorkspaceSidebar.module.css";

export interface ProjectEntry extends ProjectSessions {
	/** True when a pi process is running for this directory. */
	running: boolean;
	/** True while that process is mid-turn. */
	busy: boolean;
	/** How many of this directory's sessions have a live pi process. */
	live: number;
}

/** What a click on a row's "more" button asks the sidebar to place. */
export type MenuTarget =
	| { kind: "project"; cwd: string; name: string }
	| { kind: "session"; cwd: string; path: string; title: string };

/** The state a collapsed group shows: a run in progress outranks a failure, a failure a finish. */
export function worstFlagOf(
	entry: ProjectEntry,
	activeSessionPath: string | null,
	flags: Record<string, SessionFlag>,
): SessionFlag["state"] | undefined {
	let found: SessionFlag["state"] | undefined;
	for (const session of entry.sessions) {
		if (session.path === activeSessionPath) continue;
		const state = flags[session.path]?.state;
		if (state === undefined) continue;
		if (state === "running") return "running";
		if (state === "error") found = "error";
		else if (found === undefined) found = "done";
	}
	return found;
}

function relativeTime(iso: string): string {
	const then = Date.parse(iso);
	if (Number.isNaN(then)) return "";
	const minutes = Math.max(0, Math.round((Date.now() - then) / 60000));
	if (minutes < 1) return "now";
	if (minutes < 60) return `${minutes}m`;
	const hours = Math.round(minutes / 60);
	if (hours < 24) return `${hours}h`;
	const days = Math.round(hours / 24);
	return `${days}d`;
}

export function sessionLabel(session: SessionSummary): string {
	if (session.name && session.name.trim().length > 0) return session.name;
	if (session.preview.trim().length > 0) return session.preview;
	return "未命名会话";
}

export interface ProjectGroupProps {
	entry: ProjectEntry;
	expanded: boolean;
	/** True for the workspace the transcript is painting. */
	active: boolean;
	activeSessionPath: string | null;
	/** Background run state per session path; stable while only the transcript changes. */
	flags: Record<string, SessionFlag>;
	projectMenuOpen: boolean;
	/** Set only on the group that owns the session whose menu is open. */
	sessionMenuPath: string | null;
	/** True for the project holding the draft (新会话 · 未开始) nobody has sent yet. */
	draftOpen?: boolean;
	onDiscardDraft?: () => void;
	onToggle: (cwd: string, expanded: boolean) => void;
	onActivate: (cwd: string) => void;
	onStartSession: (cwd: string) => void;
	onSwitchSession: (cwd: string, path: string) => void;
	onOpenMenu: (rect: DOMRect, target: MenuTarget) => void;
	onCloseMenu: () => void;
}

export const ProjectGroup = memo(function ProjectGroup({
	entry,
	expanded,
	active,
	activeSessionPath,
	flags,
	projectMenuOpen,
	sessionMenuPath,
	draftOpen = false,
	onDiscardDraft,
	onToggle,
	onActivate,
	onStartSession,
	onSwitchSession,
	onOpenMenu,
	onCloseMenu,
}: ProjectGroupProps) {
	// Collapsed, the session rows are hidden, so the run state of the whole group has to
	// surface on its own row: a finished background turn must not go unnoticed.
	const groupFlag = expanded ? undefined : worstFlagOf(entry, activeSessionPath, flags);
	return (
		<div className={styles.wsGroup}>
			<div
				className={styles.wsRow}
				data-active={active ? "true" : "false"}
				data-menu-open={projectMenuOpen ? "true" : "false"}
			>
				<button
					type="button"
					className={styles.wsChevronBtn}
					onClick={() => onToggle(entry.cwd, expanded)}
					aria-expanded={expanded}
					aria-label={`${entry.name} 展开或收起`}
				>
					<span className={styles.wsChevron} data-expanded={expanded ? "true" : "false"}>
						<SvgIcon name="chevronRight" size={11} />
					</span>
				</button>
				<button
					type="button"
					className={styles.wsToggle}
					title={entry.exists ? `${entry.name} · ${entry.cwd}` : `${entry.cwd} 已不存在`}
					disabled={!entry.exists}
					onClick={() => onActivate(entry.cwd)}
				>
					<SvgIcon name={expanded ? "folderOpen" : "folder"} size={13} />
					<span className={styles.wsName}>{entry.name}</span>
					{/* Run state belongs to a session row: one workspace can hold many sessions, so
					    a spinner here would not say which one is running. Only a finished run
					    surfaces on the group, and only while its rows are hidden. */}
					{groupFlag === "done" || groupFlag === "error" ? (
						<span
							className={styles.sessionDone}
							data-error={groupFlag === "error" ? "true" : "false"}
							title={groupFlag === "error" ? "有会话的上一次后台运行失败" : "有会话的后台运行已结束"}
						/>
					) : null}
					{/* A directory with no pi process: the row says so instead of pretending. */}
					{entry.running ? null : <span className={styles.wsStatus}>未启动</span>}
					{active ? <span className={styles.wsActiveDot} title="当前工作区" /> : null}
				</button>

				<div className={styles.rowActions}>
					<button
						type="button"
						className={styles.inlineIconBtn}
						data-new-btn="true"
						disabled={!entry.exists}
						aria-label={`在 ${entry.name} 新建会话`}
						onClick={() => onStartSession(entry.cwd)}
					>
						<SvgIcon name="plus" size={12} />
					</button>
					<button
						type="button"
						data-more-btn="true"
						className={styles.inlineIconBtn}
						onClick={(event) => {
							event.stopPropagation();
							if (projectMenuOpen) {
								onCloseMenu();
								return;
							}
							onOpenMenu(event.currentTarget.getBoundingClientRect(), {
								kind: "project",
								cwd: entry.cwd,
								name: entry.name,
							});
						}}
						aria-label={`${entry.name} 更多操作`}
					>
						<SvgIcon name="more" size={13} />
					</button>
				</div>
			</div>

			{expanded ? (
				<div className={styles.treeChildren}>
					{/* A draft has no file and no process, so it gets a row that says exactly that. */}
					{draftOpen ? (
						<div className={styles.draftRow}>
							<span className={styles.draftGlyph}>·</span>
							<span className={styles.draftLabel}>新会话 · 未开始</span>
							<button
								type="button"
								className={styles.draftDiscard}
								onClick={onDiscardDraft}
								aria-label="丢弃这个草稿会话"
								title="丢弃这个草稿会话：什么都没创建，也不会有文件"
							>
								<SvgIcon name="close" size={11} />
							</button>
						</div>
					) : null}
					{entry.sessions.length === 0 ? (
						<button
							type="button"
							className={styles.emptySessionBtn}
							disabled={!entry.exists}
							onClick={() => onStartSession(entry.cwd)}
						>
							+ 新建会话
						</button>
					) : (
						entry.sessions.map((session) => {
							const sessionActive = activeSessionPath === session.path;
							const sessionMenuOpen = sessionMenuPath === session.path;
							// Background work: a session we are not painting can still be running,
							// and one that just finished keeps a dot until it is opened.
							// A flag only matters for a session you are not looking at.
							const flag = sessionActive ? undefined : flags[session.path];
							return (
								<div
									key={session.path}
									className={styles.sessionRow}
									data-active={sessionActive ? "true" : "false"}
									data-menu-open={sessionMenuOpen ? "true" : "false"}
								>
									<button
										type="button"
										className={styles.sessionMain}
										onClick={() => onSwitchSession(entry.cwd, session.path)}
									>
										<span className={styles.sessionGlyph} data-active={sessionActive ? "true" : "false"}>
											{sessionActive ? "●" : "·"}
										</span>
										<span className={styles.sessionTitle}>{sessionLabel(session)}</span>
										{flag?.state === "running" ? (
											<span className={styles.spinner} title="会话运行中" />
										) : flag?.state === "done" || flag?.state === "error" ? (
											<span
												className={styles.sessionDone}
												data-error={flag.state === "error" ? "true" : "false"}
												title={flag.state === "error" ? "上一次运行失败" : "后台运行已结束"}
											/>
										) : null}
									</button>

									<div className={styles.sessionRight}>
										<span className={styles.sessionMeta}>{relativeTime(session.updatedAt)}</span>
										<button
											type="button"
											data-more-btn="true"
											className={styles.sessionMoreBtn}
											onClick={(event) => {
												event.stopPropagation();
												if (sessionMenuOpen) {
													onCloseMenu();
													return;
												}
												onOpenMenu(event.currentTarget.getBoundingClientRect(), {
													kind: "session",
													cwd: entry.cwd,
													path: session.path,
													title: sessionLabel(session),
												});
											}}
											aria-label={`${sessionLabel(session)} 更多操作`}
										>
											<SvgIcon name="more" size={13} />
										</button>
									</div>
								</div>
							);
						})
					)}
				</div>
			) : null}
		</div>
	);
});
