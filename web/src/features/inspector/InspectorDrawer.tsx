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
import { formatTokens } from "../../format/index.ts";
import { readContext, shortId } from "./session-view.ts";
import styles from "./InspectorDrawer.module.css";

/** How long the content stays mounted while the drawer slides out (`--duration-normal`). */
const EXIT_MS = 260;

const PANEL_TITLES: Record<InspectorPanel, { title: string }> = {
	session: { title: "会话检视" },
	files: { title: "项目目录" },
	extension: { title: "扩展面板" },
};

function LedgerRow({ label, value }: { label: string; value: string }) {
	return (
		<div className={styles.ledgerRow}>
			<span className={styles.ledgerLabel}>{label}</span>
			<span className={`${styles.ledgerValue} tabular`}>{value}</span>
		</div>
	);
}

/**
 * Session identity, context budget and token ledger: everything a live process reports about
 * itself, in the order a reader asks for it — which session, how much room is left, what it
 * cost.
 *
 * The rule this panel follows is that a number with no unit and no abbreviation is not a
 * readout: `141511` is a count someone has to parse, `141.5k` is a count someone can compare
 * against `196k` at a glance. Zeros are dropped, because a row of them pushes the three
 * figures that change below the fold.
 */
function SessionPanel() {
	const { state } = useConsole();
	const session = state.session;
	const stats = state.stats;
	const context = readContext(stats?.contextUsage);
	const transport = state.connection === "bridge" ? "本机 pi" : "演示数据";
	const queue = state.queued.steering.length + state.queued.followUp.length;

	return (
		<>
			<section className={styles.identity}>
				<span className={styles.identityProject}>{state.project?.name ?? "--"}</span>
				<span className={styles.identityPill}>{transport}</span>
				<span className={styles.identityPill}>{state.turns.length} 轮</span>
			</section>

			<section className={`${styles.contextCard} ${context.tight ? styles.contextTight : ""}`}>
				<div className={styles.contextHead}>
					<span className={styles.contextLabel}>上下文</span>
					<span className={`${styles.contextPercent} tabular`}>{context.percent}%</span>
				</div>
				<div
					className={styles.contextBar}
					role="meter"
					aria-label="上下文占用"
					aria-valuenow={context.percent}
					aria-valuemin={0}
					aria-valuemax={100}
				>
					<span className={styles.contextFill} style={{ width: `${context.percent}%` }} />
				</div>
				<div className={styles.contextScale}>
					<span>
						{context.used} / {context.window} tokens
					</span>
					{context.remaining === null ? null : <span>剩 {context.remaining}</span>}
				</div>
			</section>

			{stats === null ? null : (
				<section className={styles.ledger}>
					<div className={styles.ledgerHead}>用量</div>
					<LedgerRow label="输入" value={formatTokens(stats.tokens.input)} />
					<LedgerRow label="输出" value={formatTokens(stats.tokens.output)} />
					{stats.tokens.cacheRead > 0 ? (
						<LedgerRow label="缓存读" value={formatTokens(stats.tokens.cacheRead)} />
					) : null}
					{stats.tokens.cacheWrite > 0 ? (
						<LedgerRow label="缓存写" value={formatTokens(stats.tokens.cacheWrite)} />
					) : null}
					{stats.toolCalls > 0 ? <LedgerRow label="工具调用" value={formatTokens(stats.toolCalls)} /> : null}
				</section>
			)}

			{queue === 0 ? null : (
				<section className={styles.ledger}>
					<div className={styles.ledgerHead}>队列</div>
					{state.queued.steering.length > 0 ? (
						<LedgerRow label="插入队列" value={String(state.queued.steering.length)} />
					) : null}
					{state.queued.followUp.length > 0 ? (
						<LedgerRow label="后续队列" value={String(state.queued.followUp.length)} />
					) : null}
				</section>
			)}

			<footer className={styles.footer}>
				<div className={styles.footerRow}>
					<span className={styles.footerText} title={session?.sessionId ?? ""}>
						{shortId(session?.sessionId)}
						{session === null || session === undefined ? null : ` · ${session.messageCount} 条`}
					</span>
					{session === null || session === undefined ? null : (
						<CopyButton text={session.sessionId} label="复制会话 ID" iconOnly />
					)}
				</div>
				{session?.sessionFile ? (
					<div className={styles.footerRow}>
						<span className={styles.footerText} title={session.sessionFile}>
							会话日志
						</span>
						<CopyButton text={session.sessionFile} label="复制会话日志路径" iconOnly />
					</div>
				) : null}
			</footer>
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
							<span className={styles.headerIcon} aria-hidden="true">
								<svg viewBox="0 0 32 32" fill="none">
									<path d="M5 10.5C5 7.46 7.46 5 10.5 5h11C24.54 5 27 7.46 27 10.5v11c0 3.04-2.46 5.5-5.5 5.5h-11C7.46 27 5 24.54 5 21.5v-11Z" fill="currentColor" opacity=".18" />
									{shown === "files" ? <path d="M9.5 13.5v7c0 1.1.9 2 2 2h9c1.1 0 2-.9 2-2v-6c0-1.1-.9-2-2-2h-4l-1.5-2h-3.5c-1.1 0-2 .9-2 2v1Z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" /> : <path d="M10 19.5c1.8 0 2-7 4.1-7 1.9 0 1.9 7 3.8 7 2.1 0 2.3-7 4.1-7" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />}
								</svg>
							</span>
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
