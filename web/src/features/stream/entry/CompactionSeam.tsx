/**
 * Where the conversation was folded, drawn as one line in the place it happened.
 *
 * pi replaces earlier turns with a summary; without this line the conversation silently
 * starts forgetting things it was told. The line sits inside the turn whose work it
 * interrupted, because that is where the fold is: it took the steps above it and nothing
 * below, and hoisting it above the page (or stacking the session's folds in one banner) says
 * "something was folded, somewhere" while hiding which part of the work went.
 *
 * A fold the console watches happen is the same line in two states: spinning while pi folds,
 * then a finished line whose summary is one click away. Consecutive folds with no message
 * between them are one line with a count — that is one moment, not a pile.
 */

import { useState } from "react";
import { Markdown } from "./Markdown.tsx";
import type { CompactionEntry } from "../turn/rows.ts";
import styles from "./CompactionSeam.module.css";

/** `123456` → `123.5k`, because a token count is read, not added up. */
function tokens(value: number): string {
	return value >= 1000 ? `${(value / 1000).toFixed(1)}k` : String(value);
}

/** ` · 123.5k → 41.2k tokens` when the fold reported both ends, nothing when it did not. */
function range(entries: CompactionEntry[]): string {
	const only = entries.length === 1 ? entries[0] : undefined;
	if (only?.tokensBefore === undefined || only.tokensAfter === undefined) return "";
	return ` · ${tokens(only.tokensBefore)} → ${tokens(only.tokensAfter)} tokens`;
}

export function CompactionSeam({ entries }: { entries: CompactionEntry[] }) {
	const [open, setOpen] = useState(false);
	const running = entries.find((entry) => entry.state === "running");
	if (running !== undefined) {
		return (
			<div className={styles.compactionRow}>
				<div className={styles.compactionLine}>
					<span className={styles.compactionRule} aria-hidden="true" />
					<span className={styles.compactionText} role="status">
						<span className={styles.spinner} aria-hidden="true" />
						压缩中
					</span>
					<span className={styles.compactionRule} aria-hidden="true" />
				</div>
			</div>
		);
	}

	const aborted = entries.some((entry) => entry.aborted === true);
	const summarised = entries.some((entry) => entry.summary !== undefined);
	const count = entries.length > 1 ? ` ×${entries.length}` : "";
	const label = aborted
		? `压缩已中止${count}`
		: `压缩完毕${count}${range(entries)}${summarised ? (open ? " · 点击收起" : " · 点击查看") : ""}`;

	if (!summarised) {
		return (
			<div className={styles.compactionRow}>
				<div className={styles.compactionLine}>
					<span className={styles.compactionRule} aria-hidden="true" />
					<span className={styles.compactionText}>{label}</span>
					<span className={styles.compactionRule} aria-hidden="true" />
				</div>
			</div>
		);
	}

	return (
		<div className={styles.compactionRow}>
				<div className={styles.compactionSticky}>
					<button
						type="button"
						className={styles.compactionToggle}
						onClick={() => setOpen((value) => !value)}
						aria-expanded={open}
					>
						<span className={styles.compactionRule} aria-hidden="true" />
						<span className={styles.compactionText}>{label}</span>
						<span className={styles.compactionRule} aria-hidden="true" />
					</button>
				</div>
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
