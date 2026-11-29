/**
 * The three ways a transcript can be empty, each saying what the next click does.
 *
 * A console that paints a session without a process is the normal first screen: the
 * bridge reads the session file and nothing is spawned. So the empty state has to offer
 * the three first moves (resume, new, another project) instead of "正在加载会话".
 */

import type { PreflightChange } from "../../api/types.ts";
import { SvgIcon } from "../../primitives/index.ts";
import { useConsole } from "../../state/console-store.tsx";
import { EmptySurveyCanvas } from "./EmptySurveyCanvas.tsx";
import styles from "./EmptyTranscript.module.css";

/** The project name for a directory the sidebar may not be painting right now. */
function projectNameOf(cwd: string, projects: { cwd: string; name: string }[]): string {
	const known = projects.find((project) => project.cwd === cwd);
	if (known !== undefined) return known.name;
	return cwd.split("/").filter(Boolean).at(-1) ?? cwd;
}

function openProjects(setSidebarCollapsed: (collapsed: boolean) => void) {
	setSidebarCollapsed(false);
}

/**
 * A project the bridge pruned, or one it took its sessions off, is why this screen may be
 * emptier than the operator remembers. Said once, with where the conversations went.
 */
function movedToTrash(changes: readonly PreflightChange[]): boolean {
	return changes.some((change) => change.kind === "sessions_trashed" || change.kind === "workspace_pruned");
}

const TRASHED_NOTE = "控制台移除了目录已不存在的项目，这些项目的对话已移入回收站文件夹，可以恢复。";

export function EmptyTranscript() {
	const { state, startDraft, discardDraft, openSession, setSidebarCollapsed } = useConsole();
	const cwd = state.project?.cwd ?? null;
	const session = state.session;
	const trashed = movedToTrash(state.preflight?.changes ?? []);

	if (state.draftSession !== null) {
		const draftCwd = state.draftSession.cwd;
		return (
			<div className={styles.page}>
				<section className={styles.card}>
					<div className={styles.head}>
						<span className={styles.tag}>新会话 · 未开始</span>
						<span className={styles.headMeta}>
							{projectNameOf(draftCwd, [...state.projects, ...state.workspaces])}
						</span>
					</div>
					<p className={styles.lead}>
						还没有发出任何消息：没有进程，也没有会话文件。发出第一条消息时才会创建它。
					</p>
					{trashed ? <p className={styles.note}>{TRASHED_NOTE}</p> : null}
					<div className={styles.actions}>
						<button
							type="button"
							className={styles.secondary}
							onClick={() => document.getElementById("litepi-composer")?.focus()}
						>
							<SvgIcon name="edit" size={12} />
							开始输入
						</button>
						<button type="button" className={styles.ghost} onClick={discardDraft}>
							<SvgIcon name="close" size={12} />
							丢弃这个草稿
						</button>
					</div>
				</section>
			</div>
		);
	}

	if (session === null || cwd === null) {
		return (
			<div className={styles.page}>
				<section className={styles.card}>
					<div className={styles.head}>
						<span className={styles.tag}>
							{cwd === null ? "还没有项目" : "这个项目还没有会话"}
						</span>
					</div>
					<p className={styles.lead}>
						{cwd === null
							? "侧栏是空的。添加一个目录，桥会读出它已有的会话；不会启动任何进程。"
							: "新建一个会话，或者换一个项目。两者都不会立刻启动 pi。"}
					</p>
					{trashed ? <p className={styles.note}>{TRASHED_NOTE}</p> : null}
					<div className={styles.actions}>
						{cwd === null ? (
							<button type="button" className={styles.primary} onClick={() => openProjects(setSidebarCollapsed)}>
								<SvgIcon name="folder" size={12} />
								添加目录
							</button>
						) : (
							<button type="button" className={styles.primary} onClick={() => startDraft(cwd)}>
								<SvgIcon name="plus" size={12} />
								新建会话
							</button>
						)}
						<button type="button" className={styles.secondary} onClick={() => openProjects(setSidebarCollapsed)}>
							<SvgIcon name="workspace" size={12} />
							打开其它项目
						</button>
					</div>
				</section>
			</div>
		);
	}

	const sessionFile = session.sessionFile;
	const statusLine =
		state.process === "stopped" ? "未启动 · 发送消息时才会启动 pi" : "已启动 · 这个会话还没有回合";

	return (
		<div className={styles.page}>
			<EmptySurveyCanvas projectName={state.project?.name ?? "pi"}>
				<div className={styles.actions}>
					{sessionFile ? (
						<button
							type="button"
							className={styles.primary}
							onClick={() => void openSession(cwd, sessionFile)}
						>
							<SvgIcon name="play" size={12} />
							继续上次会话
							{session.sessionName ? ` · ${session.sessionName}` : ""}
						</button>
					) : null}
					<button type="button" className={styles.secondary} onClick={() => startDraft(cwd)}>
						<SvgIcon name="plus" size={12} />
						新会话
					</button>
					<button type="button" className={styles.secondary} onClick={() => openProjects(setSidebarCollapsed)}>
						<SvgIcon name="workspace" size={12} />
						打开其它项目
					</button>
				</div>
				<span className={styles.status}>{statusLine}</span>
				{trashed ? <p className={styles.note}>{TRASHED_NOTE}</p> : null}
			</EmptySurveyCanvas>
		</div>
	);
}
