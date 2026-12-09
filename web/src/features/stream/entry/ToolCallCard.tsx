/**
 * One tool call: a summary row that stays folded by default, and the detail behind it.
 *
 * `edit` shows a diff of what it replaced, `write` the new text, `bash` the command and
 * its coloured output; anything else falls back to arguments JSON plus output. Output is
 * capped and scrolls inside the card, because a tool can print thousands of lines.
 */

import { memo, useEffect, useState } from "react";
import type { ToolCallView } from "../../../api/types.ts";
import { SvgIcon, useLeadTip } from "../../../primitives/index.ts";
import { AnsiText } from "./AnsiText.tsx";
import styles from "./ToolCallCard.module.css";

export interface ToolCallCardProps {
	tool: ToolCallView;
	/** True when the call was cut off by 中止 rather than by pi finishing the turn. */
	aborted?: boolean;
}

function formatDuration(durationMs: number): string {
	return durationMs >= 1000 ? `${(durationMs / 1000).toFixed(2)}s` : `${durationMs}ms`;
}

/** Where a call lives on the summary row: the path, or the command's first word. */
function statusGlyph(status: ToolCallView["status"]): string {
	if (status === "running" || status === "preparing") return "◐";
	if (status === "cancelled") return "⊘";
	return status === "error" ? "✕" : "✓";
}

function DetailSection({
	title,
	children,
	action,
}: {
	title: string;
	children: React.ReactNode;
	action?: React.ReactNode;
}) {
	return (
		<div className={styles.section}>
			<div className={styles.blockHeader}>
				<span>{title}</span>
				{action}
			</div>
			{children}
		</div>
	);
}

/** One replacement, drawn as the lines it removes above the lines it adds. */
function DiffHunk({ old, new: added }: { old: string; new: string }) {
	const removed = old.split("\n");
	const inserted = added.split("\n");
	return (
		<div className={styles.diffHunk}>
			{removed.map((line, index) => (
				<div key={`-${index}`} className={styles.diffLine} data-kind="del">
					<span className={styles.diffMark}>−</span>
					<span className={styles.diffText}>{line}</span>
				</div>
			))}
			{inserted.map((line, index) => (
				<div key={`+${index}`} className={styles.diffLine} data-kind="add">
					<span className={styles.diffMark}>+</span>
					<span className={styles.diffText}>{line}</span>
				</div>
			))}
		</div>
	);
}

/**
 * What a capped body needs to be keyboard-scrollable, and nothing when it is not on screen:
 * a folded card keeps its body in the DOM at zero height, and a focus stop in there is a
 * stop that goes nowhere. The label names the file or the tool, because an unlabelled pre
 * reads as one enormous run of text.
 */
function scrollRegion(expanded: boolean, label: string): React.HTMLAttributes<HTMLElement> {
	return expanded ? { tabIndex: 0, role: "region", "aria-label": label } : {};
}

/** The call's output: the same block for the generic fallback and for a structured view. */
function OutputSection({ tool, expanded }: { tool: ToolCallView; expanded: boolean }) {
	return (
		<DetailSection title={tool.status === "error" ? "输出 · 失败" : "输出"}>
			{tool.output.length > 0 ? (
				<pre className={styles.outputBox} {...scrollRegion(expanded, `${tool.name} 输出`)}>
					<AnsiText text={tool.output} />
				</pre>
			) : (
				<div className={styles.emptyOutput}>
					{tool.status === "running" ? "等待工具输出..." : "(无输出)"}
				</div>
			)}
		</DetailSection>
	);
}

function ArgumentRow({ label, value }: { label: string; value: string }) {
	return (
		<div className={styles.argRow}>
			<span className={styles.argLabel}>{label}</span>
			<span className={styles.argValue}>{value}</span>
		</div>
	);
}

/** A subagent's task, a search's queries, a sweep's range — the three the extensions add. */
function StructuredArguments({ view }: { view: NonNullable<ToolCallView["view"]> }) {
	if (view.kind === "subagent") {
		// The summary row already names the agent and its label; the body is the task itself.
		return (
			<DetailSection title="任务">
				{view.background ? <div className={styles.argTag}>后台运行</div> : null}
				<pre className={styles.commandBox}>{view.task}</pre>
			</DetailSection>
		);
	}
	if (view.kind === "search") {
		return (
			<DetailSection title={view.limit === undefined ? "查询" : `查询 · 每次 ${view.limit} 条`}>
				<div className={styles.argChips}>
					{view.queries.map((query) => (
						<span className={styles.argChip} key={query}>
							{query}
						</span>
					))}
				</div>
			</DetailSection>
		);
	}
	if (view.kind === "diagnostics") {
		return (
			<DetailSection title="诊断范围">
				<ArgumentRow label="来源" value={view.source} />
				{view.scope === undefined ? null : <ArgumentRow label="范围" value={view.scope} />}
				{view.mode === undefined ? null : <ArgumentRow label="模式" value={view.mode} />}
				{view.paths.length === 0 ? null : <ArgumentRow label="目标" value={view.paths.join("  ")} />}
			</DetailSection>
		);
	}
	return null;
}

function ToolBody({ tool, cancelled, expanded }: { tool: ToolCallView; cancelled: boolean; expanded: boolean }) {
	const view = tool.view;

	if (view?.kind === "edit") {
		const added = view.hunks.reduce((total, hunk) => total + hunk.new.split("\n").length, 0);
		const removed = view.hunks.reduce((total, hunk) => total + hunk.old.split("\n").length, 0);
		return (
			<DetailSection title={`${view.path} · −${removed} +${added}`}>
				<div className={styles.diffBox} {...scrollRegion(expanded, view.path)}>
					{view.hunks.map((hunk, index) => (
						<DiffHunk key={index} old={hunk.old} new={hunk.new} />
					))}
				</div>
			</DetailSection>
		);
	}

	if (view?.kind === "write") {
		const lines = view.content.split("\n");
		return (
			<DetailSection title={`${view.path} · 写入 ${lines.length} 行`}>
				<pre className={styles.outputBox} {...scrollRegion(expanded, view.path)}>
					<AnsiText text={view.content} />
				</pre>
			</DetailSection>
		);
	}

	if (view?.kind === "subagent" || view?.kind === "search" || view?.kind === "diagnostics") {
		return (
			<>
				<StructuredArguments view={view} />
				<OutputSection tool={tool} expanded={expanded} />
			</>
		);
	}

	if (view?.kind === "command") {
		return (
			<DetailSection
				title="命令"
				action={
					<span className={styles.exitCode} data-error={tool.status === "error" && !cancelled ? "true" : "false"}>
						{cancelled ? "⊘ 已中止" : tool.status === "error" ? "✕ 失败" : "✓ 完成"}
					</span>
				}
			>
				<pre className={styles.commandBox}>$ {view.command}</pre>
				<DetailSection title="输出">
					<pre className={styles.outputBox} {...scrollRegion(expanded, `${tool.name} 输出`)}>
						<AnsiText text={tool.output || "(无输出)"} />
					</pre>
				</DetailSection>
			</DetailSection>
		);
	}

	return (
		<>
			<DetailSection title="调用参数">
				<pre className={styles.outputBox} {...scrollRegion(expanded, `${tool.name} 调用参数`)}>
					{tool.argumentsText || "(无参数)"}
				</pre>
			</DetailSection>
			<OutputSection tool={tool} expanded={expanded} />
		</>
	);
}

export const ToolCallCard = memo(function ToolCallCard({ tool, aborted }: ToolCallCardProps) {
	const [expanded, setExpanded] = useState(false);
	const [copied, setCopied] = useState(false);
	const [liveMs, setLiveMs] = useState(0);

	const isOpen = tool.status === "running" || tool.status === "preparing";
	useEffect(() => {
		if (!isOpen) {
			setLiveMs(0);
			return;
		}
		const start = Date.now();
		const timer = window.setInterval(() => setLiveMs(Date.now() - start), 250);
		return () => window.clearInterval(timer);
	}, [isOpen]);

	const copyTip = useLeadTip(copied ? "已复制" : "复制调用与输出");

	if (tool.status === "preparing") {
		return (
			<div className={styles.preparingRow}>
				<span className={`${styles.prepDot} anim-pulse`} aria-hidden="true" />
				<span className={styles.toolLabel}>{tool.name}</span>
				<span>
					正在生成调用参数...
					{tool.argumentBytes ? ` (${tool.argumentBytes} B)` : ""}
				</span>
			</div>
		);
	}

	// pi turns an aborted tool into an error result; the turn knows it was us who stopped it.
	const isCancelled = tool.status === "cancelled" || (aborted === true && tool.status === "error");
	const isError = tool.status === "error" && !isCancelled;
	const timing = isOpen && liveMs > 0 ? `${(liveMs / 1000).toFixed(1)}s` : tool.durationMs === undefined ? "" : formatDuration(tool.durationMs);

	const handleCopy = async () => {
		const payload = `$ ${tool.summary}\n${tool.argumentsText}\n${tool.output}`;
		await navigator.clipboard?.writeText(payload).catch(() => {});
		setCopied(true);
		window.setTimeout(() => setCopied(false), 1200);
	};

	return (
		<div
			className={`${styles.card}${isError ? " anim-micro-shake" : ""}`}
			data-expanded={expanded ? "true" : "false"}
			data-error={isError ? "true" : "false"}
			data-cancelled={isCancelled ? "true" : "false"}
		>
			<div className={styles.summaryRow}>
				<button
					type="button"
					className={styles.summaryToggle}
					onClick={() => setExpanded((value) => !value)}
					aria-expanded={expanded}
				>
					<span className={styles.summaryLeft}>
						<span
							className={`${isOpen ? styles.glyphRunning : isError ? styles.glyphError : styles.glyphOk}${isOpen ? " anim-pulse" : ""}`}
							aria-hidden="true"
						>
							{isCancelled ? "⊘" : statusGlyph(tool.status)}
						</span>
						<span className={styles.toolLabel}>{tool.name}</span>
						<span className={styles.summarySep}>·</span>
						<span className={styles.summaryText}>{tool.summary}</span>
						{isCancelled ? (
							<span className={styles.cancelledTag}>{aborted ? "已手动中止" : "已中断"}</span>
						) : null}
					</span>
					<span className={styles.summaryRight}>
						{timing ? <span className="tabular">{timing}</span> : null}
						<SvgIcon name="chevron" size={12} rotated={expanded} />
					</span>
				</button>

				{expanded ? (
					<button type="button" className={styles.copyButton} onClick={() => void handleCopy()} {...copyTip}>
						<SvgIcon name={copied ? "check" : "copy"} size={12} />
					</button>
				) : null}
			</div>

			<div className={styles.caliperBody}>
				<div className={styles.caliperInner}>
					<div className={styles.detailPane}>
						<ToolBody tool={tool} cancelled={isCancelled} expanded={expanded} />
					</div>
				</div>
			</div>
		</div>
	);
});
