/**
 * What a finished turn offers: copy, re-run, and the list of files it changed.
 *
 * Copying an assistant answer and re-sending a prompt are the two moves people make most
 * often; scrolling back to find "which files did it touch" was the third.
 */

import { useState } from "react";
import type { Turn } from "../../api/types.ts";
import { SvgIcon, useLeadTip } from "../../primitives/index.ts";
import styles from "./TurnActions.module.css";

export interface TurnActionsProps {
	turn: Turn;
	/** Loads the prompt back into the composer for editing. */
	onEditPrompt: (text: string) => void;
	/** Sends the turn's prompt again as a new turn. */
	onResend: () => void;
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

export function TurnActions({ turn, onEditPrompt, onResend }: TurnActionsProps) {
	const [copied, setCopied] = useState<"answer" | "prompt" | null>(null);
	const copyAnswerTip = useLeadTip("复制这条回答");
	const copyPromptTip = useLeadTip("复制这条提问");
	const editTip = useLeadTip("把这条提问放回输入框改写");
	const resendTip = useLeadTip("按原样重新发送");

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
					<span className={styles.filesLabel}>
						{finished ? "本轮改动" : "改动中"} {files.length} 个文件
					</span>
					{files.slice(0, 4).map((path) => (
						<button
							key={path}
							type="button"
							className={styles.file}
							onClick={() => void navigator.clipboard?.writeText(path).catch(() => undefined)}
						>
							{path}
						</button>
					))}
					{files.length > 4 ? <span className={styles.more}>+{files.length - 4}</span> : null}
				</div>
			) : (
				<span />
			)}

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
							onClick={() => onEditPrompt(turn.userPrompt)}
							{...editTip}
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
					<button
						type="button"
						className={styles.action}
						onClick={onResend}
						{...resendTip}
					>
						<SvgIcon name="refresh" size={12} className={styles.actionIcon} />
						<span className={styles.label}>重新生成</span>
					</button>
				) : null}
			</div>
		</div>
	);
}
