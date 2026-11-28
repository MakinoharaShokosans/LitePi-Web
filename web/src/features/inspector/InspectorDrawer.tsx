/**
 * Right-hand inspector: session identity, context usage, token breakdown and queue state.
 *
 * It is a read-only monitor. View preferences (how thinking blocks render) belong to the
 * transcript, and pi does not expose a tool registry over RPC, so no tool list is shown.
 */

import { useState } from "react";
import { SvgIcon, useLeadTip } from "../../primitives/index.ts";
import { useConsole } from "../../state/console-store.tsx";
import styles from "./InspectorDrawer.module.css";

function MetricRow({ label, value }: { label: string; value: string }) {
	return (
		<div className={styles.metricRow}>
			<span className={styles.metricLabel}>{label}</span>
			<span className={`${styles.metricValue} tabular`}>{value}</span>
		</div>
	);
}

/** Copies `text` and shows 已复制 for a moment instead of opening a toast. */
function CopyButton({ text, label }: { text: string; label: string }) {
	const [copied, setCopied] = useState(false);
	const tip = useLeadTip(label);
	return (
		<button
			type="button"
			className={styles.copyButton}
			onClick={() => {
				void navigator.clipboard
					?.writeText(text)
					.then(() => {
						setCopied(true);
						window.setTimeout(() => setCopied(false), 1200);
					})
					.catch(() => undefined);
			}}
			{...tip}
		>
			{copied ? "已复制" : label}
		</button>
	);
}

export function InspectorDrawer() {
	const { state, setInspectorOpen } = useConsole();
	const closeTip = useLeadTip("关闭检视抽屉", "Ctrl+I");

	if (!state.inspectorOpen) return null;

	const session = state.session;
	const stats = state.stats;
	const usage = stats?.contextUsage;
	const percent = usage?.percent ?? 0;
	const contextWindow = usage?.contextWindow ?? 0;
	const transport = state.connection === "bridge" ? "本机 pi" : "演示数据";

	return (
		<>
			{/* Narrow screens float the drawer over the transcript; without a scrim the squeezed
			    column behind it reads as a broken layout rather than as covered content. */}
			<button
				type="button"
				className={styles.backdrop}
				onClick={() => setInspectorOpen(false)}
				aria-label="关闭检视抽屉"
			/>
			<aside className={styles.drawer}>
				<div className={styles.header}>
					<div className={styles.headerTitle}>
						<span className="eng-badge">INSPECT</span>
						<span className={styles.headerText}>会话检视</span>
					</div>
					<button type="button" className="eng-icon-btn" onClick={() => setInspectorOpen(false)} {...closeTip}>
						<SvgIcon name="close" size={14} />
					</button>
				</div>

				<div className={styles.body}>
					<section className={styles.section}>
						<h3 className={styles.sectionTitle}>会话</h3>
						<div className={styles.copyRow}>
							<span className={styles.copyText} title={session?.sessionId ?? ""}>
								{session?.sessionId ?? "--"}
							</span>
							{session ? <CopyButton text={session.sessionId} label="复制 ID" /> : null}
						</div>
						<MetricRow label="项目" value={state.project?.name ?? "--"} />
						<MetricRow label="消息数" value={String(session?.messageCount ?? 0)} />
						<MetricRow label="轮次" value={String(state.turns.length)} />
						{session?.sessionFile ? (
							<div className={styles.copyRow}>
								<span className={styles.copyText} title={session.sessionFile}>
									会话日志
								</span>
								<CopyButton text={session.sessionFile} label="复制路径" />
							</div>
						) : null}
					</section>

					<section className={styles.section}>
						<h3 className={styles.sectionTitle}>上下文占用</h3>
						<div
							className={styles.usageBar}
							role="meter"
							aria-label="上下文占用"
							aria-valuenow={percent}
							aria-valuemin={0}
							aria-valuemax={100}
						>
							<span className={styles.usageFill} style={{ width: `${Math.min(100, percent)}%` }} />
						</div>
						<MetricRow
							label="已用"
							value={usage?.tokens === null || usage?.tokens === undefined ? "--" : `${usage.tokens}`}
						/>
						<MetricRow label="窗口" value={contextWindow > 0 ? String(contextWindow) : "--"} />
					</section>

					<section className={styles.section}>
						<h3 className={styles.sectionTitle}>用量</h3>
						<MetricRow label="输入" value={stats ? String(stats.tokens.input) : "--"} />
						<MetricRow label="输出" value={stats ? String(stats.tokens.output) : "--"} />
						<MetricRow label="缓存读" value={stats ? String(stats.tokens.cacheRead) : "--"} />
						<MetricRow label="缓存写" value={stats ? String(stats.tokens.cacheWrite) : "--"} />
						<MetricRow label="工具调用" value={stats ? String(stats.toolCalls) : "--"} />
					</section>

					<section className={styles.section}>
						<h3 className={styles.sectionTitle}>队列</h3>
						<MetricRow label="插入队列" value={String(state.queued.steering.length)} />
						<MetricRow label="后续队列" value={String(state.queued.followUp.length)} />
						<MetricRow label="数据来源" value={transport} />
					</section>
				</div>
			</aside>
		</>
	);
}