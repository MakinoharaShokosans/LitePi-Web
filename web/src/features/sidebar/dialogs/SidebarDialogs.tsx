/**
 * The rail's dialogs: rename a session, add a project, and the two confirmations that stand
 * in front of a stopped process or a deleted session file.
 *
 * Each one owns the state of its own form and reads the store directly, the way
 * `DeleteProjectModal` does; the sidebar only decides which target is open.
 */

import { useEffect, useState } from "react";
import { BlueprintConfirmModal, BlueprintModal, SvgIcon, useLeadTip } from "../../../primitives/index.ts";
import { useConsole } from "../../../state/console-store.tsx";
import { DirectoryPicker } from "./DirectoryPicker.tsx";
import { workspaceSuggestions } from "../tree/sidebar-selection.ts";
import styles from "./SidebarDialogs.module.css";

/** The session a rename or a delete dialog was opened for. */
export interface SessionDialogTarget {
	cwd: string;
	path: string;
	title: string;
}

/** Stopping a process is never silent: a turn may be running behind it. */
export type StopTarget =
	| { kind: "session"; path: string; title: string; busy: boolean }
	| { kind: "project"; cwd: string; name: string; live: number; busy: boolean };

export interface RenameSessionModalProps {
	/** The session to rename; `null` keeps the dialog closed. */
	target: SessionDialogTarget | null;
	/** The name as it is being typed: the sidebar holds it, so Enter and ✎ submit the same value. */
	onTitle: (title: string) => void;
	onClose: () => void;
}

export function RenameSessionModal({ target, onTitle, onClose }: RenameSessionModalProps) {
	const { renameSession } = useConsole();
	const cancelTip = useLeadTip("取消", "Esc");
	const confirmTip = useLeadTip("确认提交");

	const submit = () => {
		const title = target?.title.trim() ?? "";
		if (target === null || title.length === 0) return;
		void renameSession(target.cwd, target.path, title);
		onClose();
	};

	return (
		<BlueprintModal
			open={target !== null}
			onClose={onClose}
			title="重命名会话"
			codeTag="SESSION"
			maxWidth={420}
			footer={
				<>
					<button type="button" className="eng-icon-btn" onClick={onClose} {...cancelTip}>
						<SvgIcon name="close" size={14} />
					</button>
					<button type="button" className="eng-icon-btn" data-active="true" onClick={submit} {...confirmTip}>
						<SvgIcon name="check" size={14} />
					</button>
				</>
			}
		>
			<div className={styles.modalForm}>
				<span className="mono">会话名称会写入 session_info 条目，可随时修改</span>
				<input
					className={styles.modalInput}
					value={target?.title ?? ""}
					onChange={(event) => onTitle(event.target.value)}
					onKeyDown={(event) => {
						if (event.key === "Enter") submit();
					}}
				/>
			</div>
		</BlueprintModal>
	);
}

export interface AddProjectModalProps {
	open: boolean;
	onClose: () => void;
}

export function AddProjectModal({ open, onClose }: AddProjectModalProps) {
	const { state, registerWorkspace } = useConsole();
	const [path, setPath] = useState("");
	const [error, setError] = useState<string | null>(null);
	const cancelTip = useLeadTip("取消", "Esc");
	const confirmTip = useLeadTip("确认提交");

	// A refusal belongs to the attempt that caused it: closing the dialog forgets it, so
	// reopening never shows a stale reason over an untouched field.
	useEffect(() => {
		if (!open) setError(null);
	}, [open]);

	const submit = async (candidate: string) => {
		const trimmed = candidate.trim();
		if (trimmed.length === 0) return;
		try {
			// Registering only adds the row: the transcript and the process count stay as they are.
			await registerWorkspace(trimmed);
			onClose();
			setPath("");
			setError(null);
		} catch (failure) {
			setError(failure instanceof Error ? failure.message : String(failure));
		}
	};

	const suggestions = workspaceSuggestions(state.projects, state.workspaces);

	return (
		<BlueprintModal
			open={open}
			onClose={onClose}
			title="添加项目"
			codeTag="WORKSPACE"
			maxWidth={680}
			minHeight={520}
			footer={
				<>
					<button type="button" className="eng-icon-btn" onClick={onClose} {...cancelTip}>
						<SvgIcon name="close" size={14} />
					</button>
					<button
						type="button"
						className="eng-icon-btn"
						data-active="true"
						onClick={() => void submit(path)}
						{...confirmTip}
					>
						<SvgIcon name="check" size={14} />
					</button>
				</>
			}
		>
			<div className={styles.modalForm}>
				<span className="mono">
					只把这个目录登记到侧栏，不启动 pi 进程，也不切换转录。下面直接翻目录选，路径框也能粘贴。
				</span>
				<input
					className={styles.modalInput}
					placeholder="/home/you/projects/thing"
					value={path}
					autoFocus
					onChange={(event) => setPath(event.target.value)}
					onKeyDown={(event) => {
						if (event.key === "Enter") void submit(path);
					}}
				/>
				{/* The bridge lists the host's directories: typing a path is the fallback, not
				    the way in. A pick both fills the field and registers, so browsing costs one
				    click after navigation; a refused directory keeps the dialog open. */}
				<DirectoryPicker
					initialPath={path.trim()}
					onPick={(picked) => {
						setPath(picked);
						void submit(picked);
					}}
				/>
				{error ? <span className={styles.modalError}>{error}</span> : null}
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
								onClick={() => void submit(project.cwd)}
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
	);
}

export interface StopProcessModalProps {
	/** What to stop: one session's process, or every process under a directory. */
	target: StopTarget | null;
	onClose: () => void;
}

export function StopProcessModal({ target, onClose }: StopProcessModalProps) {
	const { stopSession, closeWorkspace } = useConsole();

	return (
		<BlueprintConfirmModal
			open={target !== null}
			title={target?.kind === "project" ? "关闭项目确认" : "停止会话确认"}
			message={
				target === null
					? ""
					: target.kind === "project"
						? `会结束这个目录下 ${target.live} 个 pi 进程${target.busy ? "，其中有回合正在运行" : ""}。会话文件保留，随时可以重开。`
						: target.busy
							? "这个会话正在运行，停止会中断当前回合。会话文件保留，随时可以重开。"
							: "会话文件保留，下次点开时会重新启动 pi。"
			}
			targetDetail={target === null ? undefined : "name" in target ? target.name : target.title}
			confirmLabel="停止进程"
			onCancel={onClose}
			onConfirm={() => {
				if (target?.kind === "session") void stopSession(target.path);
				if (target?.kind === "project") void closeWorkspace(target.cwd);
				onClose();
			}}
		/>
	);
}

export interface DeleteSessionModalProps {
	/** The session whose file is about to go; `null` keeps the dialog closed. */
	target: SessionDialogTarget | null;
	onClose: () => void;
}

export function DeleteSessionModal({ target, onClose }: DeleteSessionModalProps) {
	const { deleteSession } = useConsole();

	return (
		<BlueprintConfirmModal
			open={target !== null}
			title="删除会话确认"
			message="删除会移除本地 .jsonl 会话文件，无法恢复；如果它有 pi 进程，会先停掉。"
			targetDetail={target?.title}
			confirmLabel="删除会话"
			onCancel={onClose}
			onConfirm={() => {
				if (target) void deleteSession(target.cwd, target.path);
				onClose();
			}}
		/>
	);
}
