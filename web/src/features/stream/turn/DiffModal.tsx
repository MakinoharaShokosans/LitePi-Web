/**
 * One file's diff, monospaced and coloured by line kind.
 *
 * The transcript can only promise "这些文件改了"; the review needs the lines themselves,
 * and a revert needs a decision made on them. Both live behind this one dialog.
 */

import { useEffect, useState } from "react";
import type { DiffPayload } from "../../../api/types.ts";
import { BlueprintModal, SvgIcon, useLeadTip } from "../../../primitives/index.ts";
import { useConsole } from "../../../state/console-store.tsx";
import styles from "./DiffModal.module.css";

export interface DiffModalProps {
	/** Workspace-relative path whose diff is open; `null` keeps the dialog closed. */
	path: string | null;
	onClose: () => void;
}

type LineKind = "add" | "del" | "hunk" | "meta" | "context";

/** A unified diff line, classified by its first character. */
function lineKind(line: string): LineKind {
	if (line.startsWith("+++") || line.startsWith("---")) return "meta";
	if (line.startsWith("@@")) return "hunk";
	if (line.startsWith("+")) return "add";
	if (line.startsWith("-")) return "del";
	return "context";
}

function messageOf(cause: unknown): string {
	return cause instanceof Error ? cause.message : String(cause);
}

export function DiffModal({ path, onClose }: DiffModalProps) {
	const { loadDiff } = useConsole();
	const [payload, setPayload] = useState<DiffPayload | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [expandedFiles, setExpandedFiles] = useState<Record<string, boolean>>({});
	const closeTip = useLeadTip("关闭 diff", "Esc");

	useEffect(() => {
		if (path === null) return;
		let cancelled = false;
		setPayload(null);
		setError(null);
		setExpandedFiles({});
		void loadDiff([path])
			.then((next) => {
				if (!cancelled) setPayload(next);
			})
			.catch((cause: unknown) => {
				if (!cancelled) setError(messageOf(cause));
			});
		return () => {
			cancelled = true;
		};
	}, [loadDiff, path]);

	return (
		<BlueprintModal
			open={path !== null}
			onClose={onClose}
			title={path ?? ""}
			codeTag="DIFF"
			maxWidth={860}
			minHeight={320}
			footer={
				<button type="button" className="eng-icon-btn" onClick={onClose} {...closeTip}>
					<SvgIcon name="close" size={14} />
				</button>
			}
		>
			<div className={styles.body}>
				{error === null ? null : <div className={styles.notice} data-level="error">{error}</div>}
				{payload === null && error === null ? <div className={styles.notice}>读取 diff …</div> : null}
				{payload === null
					? null
					: payload.files.map((file) => (
							<section key={file.path} className={styles.file}>
								<button
									type="button"
									className={styles.fileHead}
									aria-expanded={expandedFiles[file.path] ?? true}
									onClick={() => setExpandedFiles((current) => ({ ...current, [file.path]: !(current[file.path] ?? true) }))}
								>
									<span className={styles.filePath}>{file.path}</span>
									<span className={styles.stat} data-kind="add">+{file.insertions}</span>
									<span className={styles.stat} data-kind="del">−{file.deletions}</span>
									{file.revertable ? null : <span className={styles.locked}>无法还原</span>}
									<span className={styles.foldAction}>{expandedFiles[file.path] ?? true ? "收起" : "展开"}</span>
								</button>
								{(expandedFiles[file.path] ?? true) ? (file.diff.length === 0 ? (
									<div className={styles.notice}>没有可显示的行（新建文件或二进制）</div>
								) : (
									<pre className={styles.diff}>
										{file.diff.split("\n").map((line, index) => (
											<span key={index} className={styles.line} data-kind={lineKind(line)}>
												{line.length === 0 ? " " : line}
											</span>
										))}
									</pre>
								)) : null}
							</section>
						))}
				{payload === null || payload.files.length > 0 ? null : (
					<div className={styles.notice}>桥没有找到这些文件的改动。</div>
				)}
				<span className={styles.footnote}>
					{payload === null ? "" : payload.git ? "来自 git 工作区：还原等于 git checkout" : "来自回合开始时的快照"}
				</span>
			</div>
		</BlueprintModal>
	);
}
