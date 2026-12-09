/**
 * 删除项目…: the only action in the console that destroys conversation files.
 *
 * Two steps have to be taken before the red button works — a written acknowledgement and
 * the project's own name — because nothing here can be undone and the list under it is a
 * directory that may hold years of sessions.
 */

import { useState } from "react";
import { BlueprintModal, SvgIcon, useLeadTip } from "../../../primitives/index.ts";
import { useConsole } from "../../../state/console-store.tsx";
import styles from "./DeleteProjectModal.module.css";

export interface DeleteProjectTarget {
	cwd: string;
	name: string;
}

export interface DeleteProjectModalProps {
	/** The project to delete; `null` keeps the dialog closed. */
	target: DeleteProjectTarget | null;
	onClose: () => void;
}

/** The first few session files, so the list is evidence rather than a number. */
const SHOWN_FILES = 5;

export function DeleteProjectModal({ target, onClose }: DeleteProjectModalProps) {
	const { state, deleteProject } = useConsole();
	const [acknowledged, setAcknowledged] = useState(false);
	const [typed, setTyped] = useState("");
	const cancelTip = useLeadTip("取消", "Esc");

	const sessions = target === null ? [] : (state.projects.find((project) => project.cwd === target.cwd)?.sessions ?? []);
	const live = target === null ? [] : (state.workspaces.find((workspace) => workspace.cwd === target.cwd)?.sessions ?? []);
	const busy = live.filter((session) => session.busy).length;
	const named = target !== null && typed.trim() === target.name;
	const ready = acknowledged && named;

	return (
		<BlueprintModal
			open={target !== null}
			onClose={onClose}
			title="删除项目确认"
			codeTag="DELETE"
			maxWidth={480}
			footer={
				<>
					<button type="button" className="eng-icon-btn" onClick={onClose} {...cancelTip}>
						<SvgIcon name="close" size={14} />
					</button>
					<button
						type="button"
						className={styles.dangerAction}
						disabled={!ready}
						onClick={() => {
							if (target === null) return;
							void deleteProject(target.cwd);
							onClose();
						}}
					>
						删除项目
					</button>
				</>
			}
		>
			<div className={styles.body}>
				<p className={styles.prompt}>将删除这个项目在控制台里的记录与它的会话文件：</p>
				<ul className={styles.facts}>
					<li>
						停止 <span className="tabular">{live.length}</span> 个 pi 进程
						{busy > 0 ? `（其中 ${busy} 个正在运行，会先被中止）` : ""}
					</li>
					<li>
						删除 <span className="tabular">{sessions.length}</span> 个会话文件
					</li>
				</ul>

				{sessions.length > 0 ? (
					<div className={styles.files}>
						{sessions.slice(0, SHOWN_FILES).map((session) => (
							<span key={session.path} className={styles.file}>
								{session.path}
							</span>
						))}
						{sessions.length > SHOWN_FILES ? (
							<span className={styles.more}>还有 {sessions.length - SHOWN_FILES} 个</span>
						) : null}
					</div>
				) : null}

				<p className={styles.warning}>此操作不可恢复。</p>

				<label className={styles.check}>
					<input
						type="checkbox"
						checked={acknowledged}
						onChange={(event) => setAcknowledged(event.target.checked)}
					/>
					<span>我了解会话文件会被永久删除</span>
				</label>

				<label className={styles.field}>
					<span className={styles.fieldLabel}>
						输入项目名 <span className={styles.name}>{target?.name ?? ""}</span> 以确认
					</span>
					<input
						className={styles.input}
						value={typed}
						placeholder={target?.name ?? ""}
						onChange={(event) => setTyped(event.target.value)}
					/>
				</label>

				<span className={styles.path}>{target?.cwd ?? ""}</span>
			</div>
		</BlueprintModal>
	);
}
