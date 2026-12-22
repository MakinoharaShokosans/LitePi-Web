import { useState } from "react";
import type { ReactNode } from "react";
import { stepTotal, type Row } from "../turn/rows.ts";
import styles from "./ClusterRow.module.css";

export interface ClusterRowProps {
	row: Extract<Row, { kind: "cluster" | "work" }>;
	renderStep: (row: Row) => ReactNode;
	animating: boolean;
}

export function ClusterRow({ row, renderStep, animating }: ClusterRowProps) {
	const [open, setOpen] = useState(false);
	const whole = row.kind === "work";
	const visible = open ? row.rows : whole ? [] : row.rows;
	const count = stepTotal(row.counts);

	return (
		<div className={styles.cluster}>
			<button
				type="button"
				className={styles.clusterToggle}
				data-animating={animating && !open ? "true" : undefined}
				aria-label={open ? "收起隐藏的工作过程" : `展开 ${count} 项隐藏工作`}
				aria-expanded={open}
				onClick={() => setOpen((value) => !value)}
			>
				<span className={styles.ellipsis} aria-hidden="true"><i /><i /><i /></span>
			</button>
			{visible.map((child) => renderStep(child))}
		</div>
	);
}
