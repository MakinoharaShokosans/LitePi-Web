/**
 * Where the conversation was folded, drawn as one line across the transcript.
 *
 * pi replaces earlier turns with a summary; without this line the conversation silently
 * starts forgetting things it was told.
 *
 * Consecutive folds are one seam, not one per fold. A page painted from its newest messages
 * carries every fold of the session, and six rows of "以上对话已压缩为摘要" with their own
 * margins turned into half a screen of empty paper saying the same thing six times. One line
 * with a count says it once; the summaries are all still one click away.
 */

import { useState } from "react";
import { Markdown } from "./Markdown.tsx";
import type { CompactionEntry } from "./rows.ts";
import styles from "./InferenceStream.module.css";

export function CompactionSeam({ entries }: { entries: CompactionEntry[] }) {
	const [open, setOpen] = useState(false);
	const only = entries.length === 1 ? entries[0] : undefined;
	const range =
		only?.tokensBefore !== undefined && only.tokensAfter !== undefined
			? ` · ${only.tokensBefore} → ${only.tokensAfter} tokens`
			: "";
	const summarised = entries.some((entry) => entry.summary !== undefined);
	const hint = open ? "（点击收起）" : "（点击查看）";

	return (
		<div className={styles.compactionRow}>
			<button
				type="button"
				className={styles.compactionToggle}
				onClick={() => setOpen((value) => !value)}
				disabled={!summarised}
				aria-expanded={open}
			>
				<span className={styles.compactionRule} aria-hidden="true" />
				<span className={styles.compactionText}>
					以上对话已压缩为摘要{entries.length > 1 ? ` ×${entries.length}` : range}
					{summarised ? hint : ""}
				</span>
				<span className={styles.compactionRule} aria-hidden="true" />
			</button>
			{open ? (
				<div className={styles.compactionSummaries}>
					{entries.map((entry, index) =>
						entry.summary === undefined ? null : (
							<div key={entry.id} className={styles.compactionSummary}>
								{entries.length > 1 ? (
									<span className={styles.compactionIndex}>
										第 {index + 1} 次
										{entry.tokensBefore === undefined ? "" : ` · ${entry.tokensBefore} tokens`}
									</span>
								) : null}
								<Markdown text={entry.summary} />
							</div>
						),
					)}
				</div>
			) : null}
		</div>
	);
}
