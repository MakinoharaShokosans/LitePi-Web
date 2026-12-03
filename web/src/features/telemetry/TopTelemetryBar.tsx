/**
 * Top telemetry bar: session title, workspace, the context meter, one cost figure, run
 * state and the two drawer toggles.
 *
 * Only two numbers earn a permanent slot here: how full the context window is, because
 * that changes what you do next, and what the session has cost. The token split and the
 * rest of the frame live in the meter's hover sentence (`formatTelemetry().detail`) — a
 * row of equally weighted mono figures is what the bar used to be and what nobody read.
 */

import { useEffect, useState } from "react";
import type { ContextUsage, SessionStats } from "../../api/types.ts";
import { SvgIcon, useLeadTip } from "../../primitives/index.ts";
import { useConsole } from "../../state/console-store.tsx";
import { BackgroundSessionsPanel } from "./BackgroundSessionsPanel.tsx";
import styles from "./TopTelemetryBar.module.css";

const SEG_SLOTS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] as const;

/**
 * A stats frame as it can arrive: absent before the first refresh, and with a context
 * readout pi itself may not know (`percent`/`tokens` null when there is no window).
 */
export type TelemetryInput =
	| (Partial<Omit<SessionStats, "contextUsage">> & {
			contextUsage?: Partial<ContextUsage> | null;
		})
	| null
	| undefined;

/** What the bar prints at rest, plus the sentence that carries the numbers it dropped. */
export interface TelemetryReading {
	/** Percent full, rounded for a mono readout; null means pi has not said. */
	ctxPercent: number | null;
	/** The one money figure that stays visible, `$` included; `--` before stats land. */
	cost: string;
	/** Context, token split and cost as one sentence for the meter's title and label. */
	detail: string;
}

const NO_STATS_DETAIL = "暂无会话统计";

/** One decimal with a trailing `.0` dropped, so `86.2 万` and `110 万` both read. */
function oneDecimal(value: number): string {
	const rounded = Math.round(value * 10) / 10;
	return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

/** A token count carries its unit: a bare seven-digit integer is not a readout. */
function formatTokens(tokens: number | null | undefined): string {
	if (typeof tokens !== "number" || !Number.isFinite(tokens)) return "--";
	const whole = Math.max(0, Math.round(tokens));
	if (whole < 1000) return String(whole);
	if (whole < 10_000) return `${oneDecimal(whole / 1000)} 千`;
	return `${oneDecimal(whole / 10_000)} 万`;
}

/** Money keeps cents visible; a sub-dollar session keeps its millesimals instead of `$0.00`. */
function formatCost(cost: number | null | undefined): string {
	if (typeof cost !== "number" || !Number.isFinite(cost)) return "--";
	const safe = Math.max(0, cost);
	if (safe === 0) return "$0.00";
	return safe < 1 ? `$${safe.toFixed(3)}` : `$${safe.toFixed(2)}`;
}

/** A raw float (`1.10234375%`) is noise: whole percent above 10, one decimal below. */
function contextPercent(percent: number | null | undefined): number | null {
	if (typeof percent !== "number" || !Number.isFinite(percent)) return null;
	const clamped = Math.min(100, Math.max(0, percent));
	return clamped >= 10 ? Math.round(clamped) : Math.round(clamped * 10) / 10;
}

/** The sentence says only what is known: a field the frame omits drops its clause. */
function present(parts: Array<string | null>): string[] {
	return parts.filter((part): part is string => part !== null);
}

/**
 * The bar's whole telemetry reduced to the two figures it prints and the sentence behind
 * them. `ctxPercent` is null whenever pi has no answer, so the meter can print `--`
 * instead of a confident `0%`.
 */
export function formatTelemetry(t: TelemetryInput): TelemetryReading {
	const usage = t?.contextUsage;
	const ctxPercent = contextPercent(usage?.percent);
	const cost = formatCost(t?.cost);
	// Nothing that could fill the sentence: the bar prints two dashes and says so.
	if (!t || (usage == null && t.cost === undefined)) {
		return { ctxPercent: null, cost: "--", detail: NO_STATS_DETAIL };
	}

	const used = usage?.tokens;
	const window = usage?.contextWindow;
	const windowText =
		typeof window === "number" && Number.isFinite(window) && window > 0 ? ` / ${formatTokens(window)}` : "";
	const usedClause =
		typeof used === "number" && Number.isFinite(used)
			? `已用 ${formatTokens(used)}${windowText} token`
			: null;
	const contextClause = present([
		ctxPercent === null ? "上下文占用未知" : `上下文 ${ctxPercent}%`,
		usedClause,
	]).join("，");

	// The split is session-wide, so it only says which side of the spend moved.
	const tokens = t.tokens;
	const splitClause = tokens
		? `输入 ${formatTokens(tokens.input)} · 输出 ${formatTokens(tokens.output)} · 缓存读 ${formatTokens(tokens.cacheRead)} · 缓存写 ${formatTokens(tokens.cacheWrite)}`
		: null;

	const detail = present([contextClause, splitClause, `本会话 ${cost}`]).join("；");
	return { ctxPercent, cost, detail };
}

export function TopTelemetryBar() {
	const {
		state,
		setInspector,
		renameSession,
		refreshStats,
		abortRun,
		reconnect,
		retryBootstrap,
	} = useConsole();

	const [editingTitle, setEditingTitle] = useState(false);
	const [draftTitle, setDraftTitle] = useState("");
	/** The BG panel is this bar's own popover; nothing else in the console reads its state. */
	const [bgOpen, setBgOpen] = useState(false);
	/**
	 * Whether the console has been waiting long enough to mention it.
	 *
	 * A page that has not heard an answer says nothing at first — the entrance frame covers
	 * that window and a bar that appears for 200 ms is a flicker, not information. Past two
	 * seconds silence stops being polite: the reader is looking at a console with no data and
	 * no reason for it.
	 */
	const [waitingLong, setWaitingLong] = useState(false);
	useEffect(() => {
		if (state.connection !== "connecting") {
			setWaitingLong(false);
			return;
		}
		const timer = setTimeout(() => setWaitingLong(true), 2000);
		return () => clearTimeout(timer);
	}, [state.connection]);

	const editTip = useLeadTip("重命名当前会话");
	const refreshTip = useLeadTip("刷新会话统计与上下文占用");
	const sessionPanelTip = useLeadTip("会话信息：身份、上下文占用、用量与队列", "Ctrl+I");
	const filesPanelTip = useLeadTip("项目目录：查看并引用工作区文件");
	const extensionPanelTip = useLeadTip("扩展面板：扩展写进来的状态与进度");

	const session = state.session;
	const stats = state.stats;
	// The two figures the bar prints, and the sentence behind them; see formatTelemetry.
	const telemetry = formatTelemetry(stats);
	const percentText = telemetry.ctxPercent === null ? "--" : `${telemetry.ctxPercent}%`;
	const queued = state.queued.steering.length + state.queued.followUp.length;
	// Compaction runs with no turn of its own: without this readout the bar looks idle.
	const compacting = state.session?.isCompacting === true;
	// pi's abort stops a compaction as well as a turn, so the control covers both.
	const abortTip = useLeadTip(compacting ? "中止压缩" : "中止当前回合（Esc 需按两次）", "Esc");
	const bgTip = useLeadTip("后台会话：其它还在跑的 pi 进程");
	// 70% is where speed and cost start to move; 85% is where compaction is imminent.
	const contextLevel =
		telemetry.ctxPercent === null
			? "ok"
			: telemetry.ctxPercent >= 85
				? "high"
				: telemetry.ctxPercent >= 70
					? "warn"
					: "ok";
	// A nearly full window is the moment to act, so the advice rides along on the hover.
	const contextAdvice =
		contextLevel === "high"
			? "接近上限：压缩或开新会话能省钱也更快"
			: contextLevel === "warn"
				? "注意速度和费用"
				: "";
	const meterTitle = contextAdvice ? `${telemetry.detail}；${contextAdvice}` : telemetry.detail;
	const title = session?.sessionName ?? (state.turns.length > 0 ? "未命名会话" : "新会话");

	// Sessions running outside the painted one still cost money; without this the spend
	// of every background turn would be invisible until it is opened again.
	const background = state.workspaces
		.flatMap((workspace) => workspace.sessions)
		.filter((live) => live.path !== session?.sessionFile);
	const backgroundTokens = background.reduce((sum, live) => sum + (live.usage?.tokens ?? 0), 0);
	const backgroundCost = background.reduce((sum, live) => sum + (live.usage?.cost ?? 0), 0);
	const backgroundBusy = background.filter((live) => live.busy).length;

	const commitRename = () => {
		const path = session?.sessionFile;
		const cwd = state.project?.cwd;
		if (path && cwd && draftTitle.trim().length > 0) {
			void renameSession(cwd, path, draftTitle.trim());
		}
		setEditingTitle(false);
	};

	return (
		<header className={styles.wrapper}>
			{state.connection === "reconnecting" ? (
				<div className={styles.offlineBanner} role="alert">
					<span className={styles.offlineTag}>LINK LOST</span>
					<span>与 pi bridge 的连接断开了。后台可能已退出；重连会重新拉取当前会话。</span>
					<button type="button" className={styles.offlineAction} onClick={() => void reconnect()}>
						重连
					</button>
				</div>
			) : null}

			{state.connection === "connecting" && waitingLong ? (
				<div className={styles.offlineBanner} role="status">
					<span className={styles.offlineTag}>CONNECTING</span>
					<span>正在连接 bridge…</span>
					<button type="button" className={styles.offlineAction} onClick={() => void retryBootstrap()}>
						重新探测
					</button>
				</div>
			) : null}

			{state.connection === "demo" ? (
				<div className={styles.demoBanner} role="status">
					<span className={styles.demoTag}>DEMO TRANSPORT</span>
					<span>未连接 bridge · 界面演示，回车重放一段内置脚本</span>
					<button type="button" className={styles.demoAction} onClick={() => void retryBootstrap()}>
						重试连接
					</button>
				</div>
			) : null}

			<div className={styles.bar}>
				<div className={styles.left}>
					<div className={styles.titleWrap}>
						{editingTitle && session ? (
							<input
								className={styles.renameInput}
								value={draftTitle}
								onChange={(event) => setDraftTitle(event.target.value)}
								onBlur={commitRename}
								onKeyDown={(event) => {
									if (event.key === "Enter") commitRename();
									else if (event.key === "Escape") {
										// The window handler reads a bare Esc as "abort the turn".
										event.preventDefault();
										event.stopPropagation();
										setEditingTitle(false);
									}
								}}
							/>
						) : (
							<>
								<span className={styles.titleText} title={title}>
									{title}
								</span>
								{session?.sessionFile ? (
									<button
										type="button"
										className="eng-icon-btn"
										onClick={() => {
											setDraftTitle(session.sessionName ?? "");
											setEditingTitle(true);
										}}
										{...editTip}
									>
										<SvgIcon name="edit" size={14} />
									</button>
								) : null}
							</>
						)}
					</div>

					{state.project ? (
						<span className={styles.workspaceChip} title={state.project.cwd}>
							<SvgIcon name="folder" size={12} />
							{state.project.name}
						</span>
					) : null}

					{/* An extension's own status line, one chip per key. It is state, not an event:
					    the same key replaces itself, and an empty text removes the chip. */}
					{Object.entries(state.extensionStatus).map(([key, text]) => (
						<span key={key} className={styles.statusChip} title={key}>
							{text}
						</span>
					))}

					{/* Written to disk but not loaded by the running process: amber, not silent.
					    It stays in the bar because the bar is what you look at after a save; the
					    entry that fixes it is in the sidebar now. */}
					{state.configStale ? (
						<span className={styles.staleMark} title="配置待生效：设置里的 API 端点已写入，pi 还没重载">
							<SvgIcon name="warning" size={12} />
							<span className={styles.staleLabel}>待重载</span>
						</span>
					) : null}
				</div>

				<div className={styles.center}>
					{/* One meter, two figures, no click: it is a readout, and the numbers it no longer
					    prints line by line are in `title` and in the label the cursor cannot show. */}
					<div
						className={styles.meterGroup}
						data-level={contextLevel}
						role="group"
						aria-label={telemetry.detail}
						title={meterTitle}
					>
						<span className={styles.ctx} aria-hidden="true">
							<span className={styles.ctxLabel}>CTX</span>
							<span className={styles.segments}>
								{SEG_SLOTS.map((slot) => (
									<span
										key={slot}
										className={styles.seg}
										data-filled={
											telemetry.ctxPercent !== null && telemetry.ctxPercent >= (slot + 1) * 10
												? "true"
												: "false"
										}
									/>
								))}
							</span>
							<span className={styles.ctxValue} data-level={contextLevel}>
								{percentText}
							</span>
						</span>
						<span className={styles.cost} aria-hidden="true">
							{telemetry.cost}
						</span>
					</div>

					{/* Its own pill rather than part of the meter group: a phone hides the meter,
					    and the spend of sessions outside the transcript has to stay visible. */}
					{background.length > 0 ? (
						<button
							type="button"
							className={styles.bgMeter}
							onClick={() => setBgOpen(true)}
							{...bgTip}
						>
							<span data-level={backgroundBusy > 0 ? "warn" : undefined}>BG</span>
							<span className="tabular">
								{background.length}
								{backgroundBusy > 0 ? `·${backgroundBusy}` : ""}
							</span>
							<span className="tabular">{formatTokens(backgroundTokens)}</span>
							<span className="tabular">{formatCost(backgroundCost)}</span>
						</button>
					) : null}
				</div>

				<div className={styles.right}>
					{/* A console with no pi process says so; it is a state, not an error. */}
					{state.process === "stopped" && !state.running && !compacting ? (
						<span className={styles.idlePill} title="没有 pi 进程在跑：点开会话或发送消息时才会启动">
							○ 未启动
						</span>
					) : null}

					{state.running || compacting || queued > 0 || state.connection === "demo" ? (
						<span className={styles.statusPill}>
							<span className={styles.calibDot} aria-hidden="true">
								<span
									className={`${styles.calibRing} ${state.running || compacting ? "anim-spin-slow" : "anim-pulse-slow"}`}
									data-state={state.running || compacting ? "running" : "idle"}
									data-demo={state.connection === "demo" ? "true" : "false"}
								/>
								<span className={styles.calibCore} />
							</span>
							<span className={styles.statusLabel}>
								{compacting
									? "压缩中"
									: state.running
										? "运行中"
										: queued > 0
											? `排队 ${queued}`
											: "演示数据"}
							</span>
						</span>
					) : null}

					{state.running || compacting ? (
						<button
							type="button"
							className={styles.stopButton}
							onClick={() => void abortRun()}
							{...abortTip}
						>
							<SvgIcon name="stop" size={12} />
							<span className={styles.stopLabel}>中止</span>
						</button>
					) : null}

					<button type="button" className="eng-icon-btn" onClick={() => void refreshStats()} {...refreshTip}>
						<SvgIcon name="refresh" size={14} />
					</button>

					<button
						type="button"
						className="eng-icon-btn"
						data-active={state.inspector === "session" ? "true" : "false"}
						onClick={() => setInspector(state.inspector === "session" ? null : "session")}
						{...sessionPanelTip}
					>
						<SvgIcon name="note" size={14} />
					</button>

					<button
						type="button"
						className="eng-icon-btn"
						data-active={state.inspector === "files" ? "true" : "false"}
						onClick={() => setInspector(state.inspector === "files" ? null : "files")}
						{...filesPanelTip}
					>
						<SvgIcon name="folder" size={14} />
					</button>

					{/* Only while an extension is actually showing something: a panel button that
					    opens an empty page is a promise the console cannot keep. */}
					{Object.keys(state.extensionWidgets).length > 0 ? (
						<button
							type="button"
							className="eng-icon-btn"
							data-active={state.inspector === "extension" ? "true" : "false"}
							onClick={() => setInspector(state.inspector === "extension" ? null : "extension")}
							{...extensionPanelTip}
						>
							<SvgIcon name="plug" size={14} />
						</button>
					) : null}
				</div>
			</div>

			<BackgroundSessionsPanel open={bgOpen} onClose={() => setBgOpen(false)} />
		</header>
	);
}