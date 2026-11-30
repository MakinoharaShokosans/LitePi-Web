/**
 * The sessions running outside the one on screen: what each is doing, what it has spent,
 * and the two ways to take it down.
 *
 * Their turns keep costing money while another session is painted, so the panel is a
 * workbench, not a readout: every row can be opened, aborted or stopped from here.
 */

import { useState } from "react";
import type { LiveSession, WorkspaceInfo } from "../../api/types.ts";
import { BlueprintConfirmModal, BlueprintModal, SvgIcon, useLeadTip } from "../../primitives/index.ts";
import { useConsole } from "../../state/console-store.tsx";
import { sessionLabel } from "../../state/labels.ts";
import styles from "./BackgroundSessionsPanel.module.css";

/** Tokens as the panel shows them: four digits beat a long integer in a mono column. */
function compactTokens(tokens: number): string {
	if (tokens < 1000) return String(tokens);
	return `${(tokens / 1000).toFixed(1)}k`;
}

/** One background session, with the workspace it belongs to. */
interface Row {
	workspace: WorkspaceInfo;
	session: LiveSession;
}

export interface BackgroundSessionsPanelProps {
	open: boolean;
	onClose: () => void;
}

export function BackgroundSessionsPanel({ open, onClose }: BackgroundSessionsPanelProps) {
	const { state, openSession, switchSession, abortRun, stopSession, stopAll } = useConsole();
	const [stoppingAll, setStoppingAll] = useState(false);
	const closeTip = useLeadTip("关闭面板", "Esc");

	/** The painted session is in the transcript already; the panel is about the others. */
	const painted = state.session?.sessionFile ?? null;
	const rows: Row[] = state.workspaces.flatMap((workspace) =>
		workspace.sessions
			.filter((session) => session.path !== painted)
			.map((session) => ({ workspace, session })),
	);
	const live = state.workspaces.reduce((total, workspace) => total + workspace.sessions.length, 0);

	const nameOf = (path: string): string => {
		for (const project of state.projects) {
			const listed = project.sessions.find((session) => session.path === path);
			if (listed !== undefined) return sessionLabel(listed);
		}
		return path.split("/").filter(Boolean).at(-1) ?? path;
	};

	return (
		<>
			<BlueprintModal
				open={open}
				onClose={onClose}
				title="后台会话"
				codeTag="BG"
				maxWidth={720}
				footer={
					<>
						<button
							type="button"
							className={styles.stopAll}
							disabled={live === 0}
							onClick={() => setStoppingAll(true)}
						>
							全部停止 · {live}
						</button>
						<button type="button" className="eng-icon-btn" onClick={onClose} {...closeTip}>
							<SvgIcon name="close" size={14} />
						</button>
					</>
				}
			>
				<div className={styles.body}>
					{rows.length === 0 ? (
						<p className={styles.empty}>
							没有后台会话。这里列出的是除当前画着的会话之外、仍然占着一个 pi 进程的会话；它们的
							token 与花费照样算钱。
						</p>
					) : (
						<div className={styles.list}>
							{rows.map(({ workspace, session }) => (
								<div key={session.path} className={styles.row}>
									<div className={styles.rowMain}>
										<span className={styles.rowHead}>
											<span className={styles.project}>{workspace.name}</span>
											<span className={styles.sep}>/</span>
											<span className={styles.title}>{nameOf(session.path)}</span>
											{session.busy ? (
												<span className={styles.busy}>
													<span className={`${styles.busyDot} anim-pulse`} />忙
												</span>
											) : (
												<span className={styles.idle}>空闲</span>
											)}
										</span>
										<span className={styles.meta}>
											<span className="tabular">
												{session.usage === undefined ? "-- token" : compactTokens(session.usage.tokens)}
											</span>
											<span className="tabular">
												{session.usage === undefined ? "--" : `$${session.usage.cost.toFixed(3)}`}
											</span>
											{/* A turn started in another tab says so; without the tab id, the token is it. */}
											<span className={styles.origin} title="发起这个回合的标签页">
												{session.origin === undefined ? "本标签或无回合" : `标签 ${session.origin.slice(0, 8)}`}
											</span>
										</span>
									</div>
									<div className={styles.rowActions}>
										<button
											type="button"
											className={styles.action}
											onClick={() => {
												void openSession(workspace.cwd, session.path);
												onClose();
											}}
										>
											打开
										</button>
										<button
											type="button"
											className={styles.action}
											data-danger="true"
											disabled={!session.busy}
											onClick={() => {
												// Switching first points the client at this session, so the abort lands here.
												void switchSession(workspace.cwd, session.path);
												void abortRun();
											}}
										>
											中止
										</button>
										<button
											type="button"
											className={styles.action}
											onClick={() => void stopSession(session.path)}
										>
											停止
										</button>
									</div>
								</div>
							))}
						</div>
					)}
					<span className={styles.footnote}>
						停止只结束进程：会话文件留在磁盘上，点开会重新启动 pi，历史照常可读。
					</span>
				</div>
			</BlueprintModal>

			<BlueprintConfirmModal
				open={stoppingAll}
				title="全部停止"
				message={`将停止 ${live} 个 pi 进程，会话与文件全部保留。正在运行的回合会被打断。`}
				confirmLabel="全部停止"
				onCancel={() => setStoppingAll(false)}
				onConfirm={() => {
					setStoppingAll(false);
					void stopAll();
					onClose();
				}}
			/>
		</>
	);
}
