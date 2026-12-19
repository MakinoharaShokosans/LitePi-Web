import { useEffect, useState } from "react";
import { SvgIcon, useLeadTip } from "../../primitives/index.ts";
import { sessionLabel } from "../../state/model/labels.ts";
import { useConsole } from "../../state/console-store.tsx";
import styles from "./TopTelemetryBar.module.css";

export function TopTelemetryBar() {
	const { state, setInspector, refreshStats, abortRun, reconnect, retryBootstrap } = useConsole();
	const [waitingLong, setWaitingLong] = useState(false);

	useEffect(() => {
		if (state.connection !== "connecting") {
			setWaitingLong(false);
			return;
		}
		const timer = setTimeout(() => setWaitingLong(true), 2000);
		return () => clearTimeout(timer);
	}, [state.connection]);

	const refreshTip = useLeadTip("刷新会话统计与上下文占用");
	const sessionPanelTip = useLeadTip("会话信息：身份、上下文占用、用量与队列", "Ctrl+I");
	const filesPanelTip = useLeadTip("项目目录：查看并引用工作区文件");
	const extensionPanelTip = useLeadTip("扩展面板：扩展写进来的状态与进度");
	const session = state.session;
	const indexedSession = session?.sessionFile
		? state.projects.flatMap((project) => project.sessions).find((entry) => entry.path === session.sessionFile)
		: undefined;
	const title = session?.sessionName?.trim() || (indexedSession ? sessionLabel(indexedSession) : undefined) ||
		(state.turns.length > 0 ? "未命名会话" : "新会话");
	const compacting = state.session?.isCompacting === true;
	const abortTip = useLeadTip(compacting ? "中止压缩" : "中止当前回合（Esc 需按两次）", "Esc");

	return (
		<header className={styles.wrapper}>
			{state.connection === "reconnecting" ? (
				<div className={styles.offlineBanner} role="alert">
					<span className={styles.offlineTag}>LINK LOST</span>
					<span>与 pi bridge 的连接断开了。后台可能已退出；重连会重新拉取当前会话。</span>
					<button type="button" className={styles.offlineAction} onClick={() => void reconnect()}>重连</button>
				</div>
			) : null}
			{state.connection === "connecting" && waitingLong ? (
				<div className={styles.offlineBanner} role="status">
					<span className={styles.offlineTag}>CONNECTING</span>
					<span>正在连接 bridge…</span>
					<button type="button" className={styles.offlineAction} onClick={() => void retryBootstrap()}>重新探测</button>
				</div>
			) : null}
			{state.connection === "demo" ? (
				<div className={styles.demoBanner} role="status">
					<span className={styles.demoTag}>DEMO TRANSPORT</span>
					<span>未连接 bridge · 界面演示，回车重放一段内置脚本</span>
					<button type="button" className={styles.demoAction} onClick={() => void retryBootstrap()}>重试连接</button>
				</div>
			) : null}
			<div className={styles.bar}>
				<div className={styles.left}>
					<div className={styles.titleWrap}>
						<span className={styles.titleText} title={title}>{title}</span>
					</div>
					{state.project ? <span className={styles.workspaceChip} title={state.project.cwd}><SvgIcon name="folder" size={16} />{state.project.name}</span> : null}
					{state.configStale ? <span className={styles.staleMark} title="配置待生效：设置里的 API 端点已写入，pi 还没重载"><SvgIcon name="warning" size={12} /><span className={styles.staleLabel}>待重载</span></span> : null}
				</div>
				<div className={styles.right}>
					{state.running || compacting ? <button type="button" className={styles.stopButton} onClick={() => void abortRun()} {...abortTip}><SvgIcon name="stop" size={12} /><span className={styles.stopLabel}>中止</span></button> : null}
					<button type="button" className="eng-icon-btn" onClick={() => void refreshStats()} {...refreshTip}><SvgIcon name="refresh" size={18} /></button>
					<button type="button" className="eng-icon-btn" data-active={state.inspector === "session" ? "true" : "false"} onClick={() => setInspector(state.inspector === "session" ? null : "session")} {...sessionPanelTip}><SvgIcon name="note" size={18} /></button>
					<button type="button" className="eng-icon-btn" data-active={state.inspector === "files" ? "true" : "false"} onClick={() => setInspector(state.inspector === "files" ? null : "files")} {...filesPanelTip}><SvgIcon name="folder" size={18} /></button>
					{Object.keys(state.extensionWidgets).length > 0 ? <button type="button" className="eng-icon-btn" data-active={state.inspector === "extension" ? "true" : "false"} onClick={() => setInspector(state.inspector === "extension" ? null : "extension")} {...extensionPanelTip}><SvgIcon name="plug" size={18} /></button> : null}
				</div>
			</div>
		</header>
	);
}
