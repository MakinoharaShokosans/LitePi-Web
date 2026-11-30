/**
 * The middle of a long run of work, folded into one line.
 *
 * Collapsed it reads `思考 41 · 执行 18 · 编辑 9 …… 展开 47 步` and the newest five steps
 * below it; expanded it shows all of them and stops folding — a reader who opened it is
 * auditing, and re-closing the block under them would be the opposite of help.
 *
 * The steps are drawn by the caller (`EntryRow.tsx`): this row knows what to fold and what
 * to say about it, the dispatcher knows what a step looks like — and the two do not have to
 * import each other.
 */

import { useState } from "react";
import type { ReactNode } from "react";
import { CLUSTER_KEEP, clusterSummary, type Row } from "./rows.ts";
import styles from "./ClusterRow.module.css";

export interface ClusterRowProps {
	row: Extract<Row, { kind: "cluster" }>;
	renderStep: (row: Row) => ReactNode;
}

export function ClusterRow({ row, renderStep }: ClusterRowProps) {
	const [open, setOpen] = useState(false);
	const visible = open ? row.rows : row.rows.slice(-CLUSTER_KEEP);
	const summary = clusterSummary(row.counts);

	return (
		<div className={styles.cluster}>
			<button
				type="button"
				className={styles.clusterToggle}
				onClick={() => setOpen((value) => !value)}
				aria-expanded={open}
			>
				<span className={styles.clusterMark} aria-hidden="true" />
				<span className={styles.clusterText}>
					<span className={styles.clusterLead}>共 {row.rows.length} 步</span>
					{summary}
					{row.counts.failed > 0 ? (
						<span className={styles.clusterFailed}>{row.counts.failed} 次失败</span>
					) : null}
				</span>
				<span className={styles.clusterMore}>
					{open ? "收起" : "展开"}
					<span className={styles.clusterChevron} aria-hidden="true">
						⌄
					</span>
				</span>
			</button>
			{visible.map((child) => renderStep(child))}
		</div>
	);
}
