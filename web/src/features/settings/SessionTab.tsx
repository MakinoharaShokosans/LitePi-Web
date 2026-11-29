/**
 * The first tab of the settings dialog: what can change in the painted session's process
 * without writing a file.
 *
 * Every switch here is a runtime command. pi forgets them when that session's process
 * ends, so the tab says so once at the bottom instead of pretending they are saved
 * settings. The file-backed twin of each knob lives under 设置.
 */

import { useEffect, useState } from "react";
import type { QueueMode } from "../../api/types.ts";
import { SvgIcon, useLeadTip } from "../../primitives/index.ts";
import { useConsole } from "../../state/console-store.tsx";
import styles from "./SettingsDialog.module.css";

const QUEUE_MODES: { value: QueueMode; label: string }[] = [
	{ value: "one-at-a-time", label: "一次一条" },
	{ value: "all", label: "全部" },
];

function Switch({
	label,
	checked,
	hint,
	onChange,
}: {
	label: string;
	checked: boolean | undefined;
	hint: string;
	onChange: (next: boolean) => void;
}) {
	return (
		<div className={styles.row}>
			<div className={styles.rowText}>
				<span className={styles.rowLabel}>{label}</span>
				<span className={styles.rowHint}>{hint}</span>
			</div>
			<button
				type="button"
				role="switch"
				aria-checked={checked === true}
				aria-label={label}
				disabled={checked === undefined}
				className={styles.switch}
				data-on={checked === true}
				onClick={() => onChange(checked !== true)}
			>
				<span className={styles.switchTrack}>
					<span className={styles.switchKnob} />
				</span>
				<span className={styles.switchText}>{checked === undefined ? "未告知" : checked ? "开" : "关"}</span>
			</button>
		</div>
	);
}

function Segmented<T extends string>({
	label,
	hint,
	value,
	options,
	onChange,
}: {
	label: string;
	hint: string;
	value: T | undefined;
	options: { value: T; label: string }[];
	onChange: (next: T) => void;
}) {
	return (
		<div className={styles.row}>
			<div className={styles.rowText}>
				<span className={styles.rowLabel}>{label}</span>
				<span className={styles.rowHint}>{hint}</span>
			</div>
			<div className={styles.segmented} role="group" aria-label={label}>
				{options.map((option) => (
					<button
						key={option.value}
						type="button"
						disabled={value === undefined}
						data-active={value === option.value}
						onClick={() => onChange(option.value)}
					>
						{option.label}
					</button>
				))}
			</div>
		</div>
	);
}

export function SessionTab() {
	const { state, renameSession, setAutoCompaction, setAutoRetry, abortRetry, setSteeringMode, setFollowUpMode } =
		useConsole();
	const session = state.session;
	const [name, setName] = useState(session?.sessionName ?? "");
	const abortTip = useLeadTip("取消重试");

	// A session switch replaces what the field is editing; the name follows the paint.
	useEffect(() => {
		setName(session?.sessionName ?? "");
	}, [session?.sessionFile, session?.sessionName]);

	if (session === null) {
		return <p className={styles.empty}>没有正在查看的会话。先在左侧选一个，或新建一个。</p>;
	}

	const commitName = () => {
		const path = session.sessionFile;
		const next = name.trim();
		if (path === undefined || next === (session.sessionName ?? "")) return;
		void renameSession(state.project?.cwd ?? "", path, next);
	};

	return (
		<div className={styles.tabBody}>
			<section className={styles.group}>
				<h3 className={styles.groupTitle}>名字</h3>
				<div className={styles.row}>
					<div className={styles.rowText}>
						<span className={styles.rowLabel}>会话名</span>
						<span className={styles.rowHint}>侧栏显示的名字；只改标签，不改内容。</span>
					</div>
					<input
						className={styles.textInput}
						value={name}
						onChange={(event) => setName(event.target.value)}
						onBlur={commitName}
						onKeyDown={(event) => {
							if (event.key === "Enter") event.currentTarget.blur();
						}}
						aria-label="会话名"
						placeholder="未命名"
					/>
				</div>
			</section>

			<section className={styles.group}>
				<h3 className={styles.groupTitle}>回合之间的行为</h3>
				<Switch
					label="自动压缩"
					checked={session.autoCompactionEnabled}
					hint="上下文接近上限时自己压缩，而不是报错。"
					onChange={(next) => void setAutoCompaction(next)}
				/>
				<Switch
					label="自动重试"
					checked={session.autoRetryEnabled}
					hint="临时故障自动重试。pi 不回报这个开关的状态，只有在这里切过才显示开或关。"
					onChange={(next) => void setAutoRetry(next)}
				/>
				<div className={styles.row}>
					<div className={styles.rowText}>
						<span className={styles.rowLabel}>正在重试时</span>
						<span className={styles.rowHint}>放弃这次重试，让错误直接出现在对话里。</span>
					</div>
					<button type="button" className={styles.plainButton} onClick={() => void abortRetry()} {...abortTip}>
						<SvgIcon name="stop" size={11} />
						取消重试
					</button>
				</div>
			</section>

			<section className={styles.group}>
				<h3 className={styles.groupTitle}>排队消息</h3>
				<Segmented
					label="插话（steering）"
					hint="回合进行中打进的消息，pi 怎么读：一次一条，还是攒够一起。"
					value={session.steeringMode}
					options={QUEUE_MODES}
					onChange={(next) => void setSteeringMode(next)}
				/>
				<Segmented
					label="跟进（follow-up）"
					hint="回合结束后才发的消息，同样是一次一条或一次全部。"
					value={session.followUpMode}
					options={QUEUE_MODES}
					onChange={(next) => void setFollowUpMode(next)}
				/>
			</section>

			<p className={styles.footnote}>
				这一页的开关只作用于当前进程，换进程就回到 pi 启动时的样子。要长期生效，改下面「设置」里的同名字段。
			</p>
		</div>
	);
}
