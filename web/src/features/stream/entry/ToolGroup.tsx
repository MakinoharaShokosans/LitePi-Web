/**
 * A run of read-only tool calls folded into one row.
 *
 * An agent answering a question may read a dozen files before saying anything; printing
 * twelve cards for that buries the answer. The row names what happened and opens into the
 * individual calls, which keep their own summaries.
 */

import { useState } from "react";
import type { ToolCallView } from "../../../api/types.ts";
import { SvgIcon } from "../../../primitives/index.ts";
import { ToolCallCard } from "./ToolCallCard.tsx";
import styles from "./ToolGroup.module.css";

export interface ToolGroupProps {
	tools: ToolCallView[];
	aborted?: boolean;
}

/** The paths a read touched, deduplicated: `read` on the same file twice is one file. */
function readPaths(tools: ToolCallView[]): string[] {
	const paths = new Set<string>();
	for (const tool of tools) {
		for (const path of tool.paths ?? []) paths.add(path);
	}
	return [...paths];
}

/** "已读取 4 个文件 · 执行 2 次搜索" — the counts, in the order a person reads them. */
function summarize(tools: ToolCallView[]): string {
	const reads = tools.filter((tool) => tool.name === "read");
	const files = readPaths(reads);
	const searches = tools.filter((tool) => tool.name !== "read");
	const parts: string[] = [];
	if (files.length > 0) parts.push(`读取 ${files.length} 个文件`);
	else if (reads.length > 0) parts.push(`读取 ${reads.length} 次`);
	if (searches.length > 0) parts.push(`搜索 ${searches.length} 次`);
	if (parts.length === 0) parts.push(`${tools.length} 次读取`);
	const failed = tools.filter((tool) => tool.status === "error").length;
	if (failed > 0) parts.push(`${failed} 个失败`);
	return parts.join(" · ");
}

export function ToolGroup({ tools, aborted }: ToolGroupProps) {
	const [expanded, setExpanded] = useState(false);
	const failed = tools.some((tool) => tool.status === "error");
	const running = tools.some((tool) => tool.status === "running" || tool.status === "preparing");
	const files = readPaths(tools.filter((tool) => tool.name === "read"));

	return (
		<div className={styles.group} data-expanded={expanded ? "true" : "false"} data-error={failed ? "true" : "false"}>
			<button
				type="button"
				className={styles.summaryRow}
				onClick={() => setExpanded((value) => !value)}
				aria-expanded={expanded}
			>
				<span className={styles.left}>
					<span className={`${running ? styles.glyphRunning : failed ? styles.glyphError : styles.glyphOk}${running ? " anim-pulse" : ""}`} aria-hidden="true">
						{running ? "◐" : failed ? "✕" : "✓"}
					</span>
					<span className={styles.label}>已检查</span>
					<span className={styles.text}>{summarize(tools)}</span>
					{!expanded && files.length > 0 ? (
						<span className={styles.paths}>{files.slice(0, 3).join(" · ")}{files.length > 3 ? " …" : ""}</span>
					) : null}
				</span>
				<span className={styles.right}>
					<SvgIcon name="chevron" size={12} rotated={expanded} />
				</span>
			</button>

			{expanded ? (
				<div className={styles.children}>
					{tools.map((tool) => (
						<ToolCallCard key={tool.id} tool={tool} {...(aborted === true ? { aborted } : {})} />
					))}
				</div>
			) : null}
		</div>
	);
}
