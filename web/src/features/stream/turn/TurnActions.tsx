/**
 * What a finished turn offers: copy, ask again, and the files it changed — each one
 * openable as a diff and revertable from the row that names it.
 *
 * Copying an assistant answer and re-sending a prompt are the two moves people make most
 * often; "which files did it touch, and can I see or undo that" was the third.
 */

import { useState } from "react";
import type { Turn } from "../../../api/types.ts";
import { SvgIcon, useLeadTip } from "../../../primitives/index.ts";
import styles from "./TurnActions.module.css";

export interface TurnActionsProps {
	turn: Turn;
	/**
	 * Forks the conversation at this turn (#10): the new session keeps the history up to
	 * here, the question comes back to the composer, and the original stays whole.
	 */
	onFork: () => void;
	/** Appends the same prompt again; the console asks before it does. */
	onResend: () => void;
	/** Opens the diff of one file this turn changed. */
	onViewDiff: (path: string) => void;
	/** Reverts one file; the console asks before it does. */
	onRevert: (path: string) => void;
}

/** Every markdown block of the turn, in order: what 复制全文 copies. */
function transcriptOf(turn: Turn): string {
	return turn.entries
		.flatMap((entry) => (entry.kind === "markdown" ? [entry.text] : []))
		.join("\n\n")
		.trim();
}

/** File paths this turn's `edit` / `write` calls touched, first mention wins. */
function changedFiles(turn: Turn): string[] {
	const paths: string[] = [];
	for (const entry of turn.entries) {
		if (entry.kind !== "tool" || entry.tool.view === undefined) continue;
		const view = entry.tool.view;
		if (view.kind !== "edit" && view.kind !== "write") continue;
		if (!paths.includes(view.path)) paths.push(view.path);
	}
	return paths;
}

export function TurnActions({ turn, onFork, onResend, onViewDiff, onRevert }: TurnActionsProps) {
	const [copied, setCopied] = useState<"answer" | "prompt" | null>(null);
	const [filesOpen, setFilesOpen] = useState(false);
	const copyAnswerTip = useLeadTip("复制这条回答");
	const copyPromptTip = useLeadTip("复制这条提问");
	const forkTip = useLeadTip("编辑重发：从这一轮分叉，历史保留到本轮之前，提问回到输入框；原会话完整保留");
	const resendTip = useLeadTip("再问一次：会在对话末尾追加同一条问题，旧回答仍在上下文里");
	const diffTip = useLeadTip("查看这个文件的 diff");
	const revertTip = useLeadTip("把这个文件还原到回合开始前");

	const answer = transcriptOf(turn);
	const files = changedFiles(turn);
	const finished = turn.status !== "streaming";

	const copy = (value: string, what: "answer" | "prompt") => {
		void navigator.clipboard?.writeText(value).then(() => {
			setCopied(what);
			window.setTimeout(() => setCopied((current) => (current === what ? null : current)), 1200);
		});
	};

	return (
		<div className={styles.footer}>
			{files.length > 0 ? (
				<div className={styles.files} data-count={files.length}>
					<button
						type="button"
						className={styles.filesToggle}
						aria-expanded={filesOpen}
						onClick={() => setFilesOpen((open) => !open)}
					>
						<SvgIcon name="chevronRight" size={12} />
						<span className={styles.filesLabel}>
							{finished ? "本轮改动" : "改动中"} {files.length} 个文件
						</span>
					</button>
					{filesOpen ? files.map((path) => (
						<div key={path} className={styles.fileRow}>
							<button
								type="button"
								className={styles.file}
								title={`${path} · 复制路径`}
								onClick={() => void navigator.clipboard?.writeText(path).catch(() => undefined)}
							>
								{path}
							</button>
							<button type="button" className={styles.fileAction} onClick={() => onViewDiff(path)} {...diffTip}>
								查看 diff
							</button>
							<button
								type="button"
								className={styles.fileAction}
								data-danger="true"
								onClick={() => onRevert(path)}
								{...revertTip}
							>
								还原
							</button>
						</div>
					)) : null}
				</div>
			) : null}

			<div className={styles.actions}>
				{turn.userPrompt.trim().length > 0 ? (
					<>
						<button
							type="button"
							className={styles.action}
							onClick={() => copy(turn.userPrompt, "prompt")}
							{...copyPromptTip}
						>
							<SvgIcon name={copied === "prompt" ? "check" : "copy"} size={12} className={styles.actionIcon} />
							<span className={styles.label}>{copied === "prompt" ? "已复制" : "复制提问"}</span>
						</button>
						<button
							type="button"
							className={styles.action}
							onClick={onFork}
							{...forkTip}
						>
							<SvgIcon name="edit" size={12} className={styles.actionIcon} />
							<span className={styles.label}>编辑重发</span>
						</button>
					</>
				) : null}
				{answer.length > 0 ? (
					<button
						type="button"
						className={styles.action}
						onClick={() => copy(answer, "answer")}
						{...copyAnswerTip}
					>
						<SvgIcon name={copied === "answer" ? "check" : "copy"} size={12} className={styles.actionIcon} />
						<span className={styles.label}>{copied === "answer" ? "已复制" : "复制回答"}</span>
					</button>
				) : null}
				{finished && turn.userPrompt.trim().length > 0 ? (
					<button type="button" className={styles.action} onClick={onResend} {...resendTip}>
						<SvgIcon name="refresh" size={12} className={styles.actionIcon} />
						<span className={styles.label}>再问一次</span>
					</button>
				) : null}
			</div>
		</div>
	);
}
