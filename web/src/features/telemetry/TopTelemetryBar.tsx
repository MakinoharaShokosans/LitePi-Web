/**
 * Top telemetry bar: session title, workspace, the provider entry, the one context
 * readout, cost, run state and the two drawer toggles.
 *
 * Model and reasoning-level pickers live in the composer, token breakdown and queue
 * state live in the inspector, and an idle console shows no state at all, so this bar
 * stays one quiet line.
 */

import { useState } from "react";
import { SvgIcon, useLeadTip } from "../../primitives/index.ts";
import { useConsole } from "../../state/console-store.tsx";
import { ProvidersPanel } from "../providers/ProvidersPanel.tsx";
import { BackgroundSessionsPanel } from "./BackgroundSessionsPanel.tsx";
import styles from "./TopTelemetryBar.module.css";

const SEG_SLOTS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] as const;

/** Tokens as the bar shows them: four digits and a suffix beat a long integer. */
function compactTokens(tokens: number): string {
	if (tokens < 1000) return String(tokens);
	if (tokens < 1_000_000) return `${(tokens / 1000).toFixed(1)}k`;
	return `${(tokens / 1_000_000).toFixed(1)}M`;
}

export function TopTelemetryBar() {
	const {
		state,
		setInspector,
		setSettingsOpen,
		renameSession,
		refreshStats,
		abortRun,
		reconnect,
		retryBootstrap,
	} = useConsole();

	const [editingTitle, setEditingTitle] = useState(false);
	const [providersOpen, setProvidersOpen] = useState(false);
	const [draftTitle, setDraftTitle] = useState("");
	/** The BG panel is this bar's own popover; nothing else in the console reads its state. */
	const [bgOpen, setBgOpen] = useState(false);

	const editTip = useLeadTip("重命名当前会话");
	const refreshTip = useLeadTip("刷新会话统计与上下文占用");
	const sessionPanelTip = useLeadTip("会话信息：身份、上下文占用、用量与队列", "Ctrl+I");
	const filesPanelTip = useLeadTip("项目目录：查看并引用工作区文件");
	const providersTip = useLeadTip("供应商与模型");
	const settingsTip = useLeadTip("设置：本会话的开关与 pi 的 settings.json", "Ctrl+,");

	const session = state.session;
	const stats = state.stats;
	const usage = stats?.contextUsage;
	const rawPercent = usage?.percent ?? 0;
	// A raw float (`1.10234375%`) is noise in a monospace readout.
	const percent = rawPercent >= 10 ? Math.round(rawPercent) : Math.round(rawPercent * 10) / 10;
	const queued = state.queued.steering.length + state.queued.followUp.length;
	// Compaction runs with no turn of its own: without this readout the bar looks idle.
	const compacting = state.session?.isCompacting === true;
	// pi's abort stops a compaction as well as a turn, so the control covers both.
	const abortTip = useLeadTip(compacting ? "中止压缩" : "中止当前回合（Esc 需按两次）", "Esc");
	const bgTip = useLeadTip("后台会话：其它还在跑的 pi 进程");
	// 70% is where speed and cost start to move; 85% is where compaction is imminent.
	const contextLevel = percent >= 85 ? "high" : percent >= 70 ? "warn" : "ok";
	const contextHint =
		contextLevel === "high"
			? `上下文已用 ${percent}%，接近上限：压缩或开新会话能省钱也更快`
			: contextLevel === "warn"
				? `上下文已用 ${percent}%，注意速度和费用`
				: "上下文占用";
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

			{state.connection === "demo" ? (
				<div className={styles.demoBanner} role="status">
					<span className={styles.demoTag}>DEMO TRANSPORT</span>
					<span>未连接 bridge · 当前为界面演示，发送已禁用</span>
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
									else if (event.key === "Escape") setEditingTitle(false);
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
										<SvgIcon name="edit" size={13} />
									</button>
								) : null}
							</>
						)}
					</div>

					{state.project ? (
						<span className={styles.workspaceChip} title={state.project.cwd}>
							<SvgIcon name="folder" size={11} />
							{state.project.name}
						</span>
					) : null}

					{/* Always reachable: a console with no key at all still has to add one. */}
					<button type="button" className={styles.providersEntry} onClick={() => setProvidersOpen(true)} {...providersTip}>
						<SvgIcon name="plug" size={12} />
						<span className={styles.providersLabel}>供应商</span>
						{/* Written to disk but not loaded by the running process: amber, not silent. */}
						{state.configStale ? <span className={styles.staleDot} title="配置待生效" /> : null}
					</button>
					{/* The tip carries the name: on a phone the label collapses to the glyph. */}
					<button
						type="button"
						className={styles.providersEntry}
						onClick={() => setSettingsOpen(true)}
						{...settingsTip}
					>
						<SvgIcon name="settings" size={12} />
						<span className={styles.providersLabel}>设置</span>
					</button>
				</div>

				<div className={styles.center}>
					<div className={styles.meterGroup} data-level={contextLevel}>
						<div className={styles.meter} title={contextHint}>
							<span data-level={contextLevel}>CTX</span>
							<span className={styles.segments}>
								{SEG_SLOTS.map((slot) => (
									<span
										key={slot}
										className={styles.seg}
										data-filled={percent >= (slot + 1) * 10 ? "true" : "false"}
									/>
								))}
							</span>
							<span className="tabular">{usage ? `${percent}%` : "--"}</span>
						</div>
						<div className={styles.meter}>
							<span>USD</span>
							<span className="tabular">{stats ? `$${stats.cost.toFixed(3)}` : "--"}</span>
						</div>
					</div>

					{/* Its own pill rather than part of the meter group: a phone hides CTX and USD,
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
							<span className="tabular">{compactTokens(backgroundTokens)}</span>
							<span className="tabular">${backgroundCost.toFixed(3)}</span>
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
									className={styles.calibRing}
									data-state={state.running || compacting ? "running" : "idle"}
									data-demo={state.connection === "demo" ? "true" : "false"}
								/>
								<span className={styles.calibCore} />
							</span>
							<span>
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
				</div>
			</div>

			<ProvidersPanel open={providersOpen} onClose={() => setProvidersOpen(false)} />
			<BackgroundSessionsPanel open={bgOpen} onClose={() => setBgOpen(false)} />
		</header>
	);
}