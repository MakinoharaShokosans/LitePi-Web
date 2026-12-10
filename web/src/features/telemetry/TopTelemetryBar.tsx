/**
 * Top telemetry bar: session title, workspace, run state and the two drawer toggles.
 *
 * The context meter and the session cost readout used to have a permanent slot here; the
 * drawer's 会话检视 panel is where they live now, and the reading they used to share —
 * `formatTelemetry`, kept alive by its own test after the slot went — is gone with them.
 */

import { useEffect, useState } from "react";
import { SvgIcon, useLeadTip } from "../../primitives/index.ts";
import { useConsole } from "../../state/console-store.tsx";
import styles from "./TopTelemetryBar.module.css";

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
	// Compaction runs with no turn of its own: without this readout the bar looks idle.
	const compacting = state.session?.isCompacting === true;
	// pi's abort stops a compaction as well as a turn, so the control covers both.
	const abortTip = useLeadTip(compacting ? "中止压缩" : "中止当前回合（Esc 需按两次）", "Esc");
	const title = session?.sessionName ?? (state.turns.length > 0 ? "未命名会话" : "新会话");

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

				<div className={styles.right}>
					{/* A console with no pi process says so; it is a state, not an error. */}
					{state.process === "stopped" && !state.running && !compacting ? (
						<span className={styles.idlePill} title="没有 pi 进程在跑：点开会话或发送消息时才会启动">
							○ 未启动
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
		</header>
	);
}