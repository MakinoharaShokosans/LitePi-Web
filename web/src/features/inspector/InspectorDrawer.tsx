/**
 * Right-hand drawer: two read-only panels behind one shell.
 *
 * `会话检视` is identity, context usage, token breakdown and queue state; `项目目录` is the
 * workspace tree the composer's `@` completion draws from. Which panel is up lives in the
 * console state, so the top bar's two buttons and the sidebar's toggle can each say whether
 * they are the active one. The shell animates both ways: the content outlives the state by
 * one transition so closing slides away what the operator was reading.
 *
 * It is a read-only monitor. View preferences (how thinking blocks render) belong to the
 * transcript, and pi does not expose a tool registry over RPC, so no tool list is shown.
 */

import { useEffect, useState } from "react";
import { SvgIcon, useLeadTip } from "../../primitives/index.ts";
import { type InspectorPanel, useConsole } from "../../state/console-store.tsx";
import { CopyButton } from "../../primitives/forms/CopyButton.tsx";
import { ExtensionPanel } from "./ExtensionPanel.tsx";
import { FilesPanel } from "./FilesPanel.tsx";
import styles from "./InspectorDrawer.module.css";

/** How long the content stays mounted while the drawer slides out (`--duration-normal`). */
const EXIT_MS = 260;

const PANEL_TITLES: Record<InspectorPanel, { badge: string; title: string }> = {
	session: { badge: "INSPECT", title: "会话检视" },
	files: { badge: "TREE", title: "项目目录" },
	extension: { badge: "EXT", title: "扩展面板" },
};

function MetricRow({ label, value }: { label: string; value: string }) {
	return (
		<div className={styles.metricRow}>
			<span className={styles.metricLabel}>{label}</span>
			<span className={`${styles.metricValue} tabular`}>{value}</span>
		</div>
	);
}

/** Session identity, spend and queue state: everything a live process reports about itself. */
function SessionPanel() {
	const { state } = useConsole();
	const session = state.session;
	const stats = state.stats;
	const usage = stats?.contextUsage;
	const percent = usage?.percent ?? 0;
	const contextWindow = usage?.contextWindow ?? 0;
	const transport = state.connection === "bridge" ? "本机 pi" : "演示数据";

	return (
		<>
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
		</>
	);
}

export function InspectorDrawer() {
	const { state, setInspector } = useConsole();
	const panel = state.inspector;
	/**
	 * The shell is always in the DOM: an element inserted with `data-open="true"` has no
	 * previous style to transition from, so a mount-on-open drawer would pop in.
	 */
	const [shown, setShown] = useState<InspectorPanel>(panel ?? "session");
	/** The panel's content, kept for one transition after closing so the slide has something to show. */
	const [content, setContent] = useState(panel !== null);
	const closeTip = useLeadTip("关闭右侧抽屉");

	// Switching panels does not blink: the content is swapped in the same render.
	if (panel !== null && shown !== panel) setShown(panel);
	if (panel !== null && !content) setContent(true);
	useEffect(() => {
		if (panel !== null) return;
		const timer = window.setTimeout(() => setContent(false), EXIT_MS);
		return () => window.clearTimeout(timer);
	}, [panel]);

	const open = panel !== null;
	const meta = PANEL_TITLES[shown];

	return (
		<>
			{/* Narrow screens float the drawer over the transcript; without a scrim the squeezed
			    column behind it reads as a broken layout rather than as covered content. */}
			<button
				type="button"
				className={styles.backdrop}
				data-open={open ? "true" : "false"}
				onClick={() => setInspector(null)}
				aria-label="关闭右侧抽屉"
				aria-hidden={!open}
				tabIndex={-1}
			/>
			<aside
				className={styles.drawer}
				data-open={open ? "true" : "false"}
				aria-label={meta.title}
				aria-hidden={!open}
				inert={!open}
			>
				<div className={styles.panel}>
					<div className={styles.header}>
						<div className={styles.headerTitle}>
							<span className="eng-badge">{meta.badge}</span>
							<span className={styles.headerText}>{meta.title}</span>
						</div>
						<button type="button" className="eng-icon-btn" onClick={() => setInspector(null)} {...closeTip}>
							<SvgIcon name="close" size={14} />
						</button>
					</div>

					{/* Keyed by panel: switching replays the content's entrance instead of
					    snapping one panel's numbers into another's frame. */}
					{content ? (
						<div className={styles.body} key={shown}>
							{shown === "session" ? <SessionPanel /> : null}
							{shown === "files" ? <FilesPanel /> : null}
							{shown === "extension" ? <ExtensionPanel /> : null}
						</div>
					) : null}
				</div>
			</aside>
		</>
	);
}
