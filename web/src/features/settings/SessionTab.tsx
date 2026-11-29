/**
 * The first pane of the settings dialog: what can change in the painted session's process
 * without writing a file.
 *
 * Every switch here is a runtime command. pi forgets them when that session's process
 * ends, so the pane says so once at the bottom instead of pretending they are saved
 * settings. Only the general behaviours live here: the session's name is a label on a row
 * in the sidebar and is renamed there, and a switch whose state pi never reports back —
 * automatic retry — is a control that can only lie about what it did.
 */

import type { QueueMode } from "../../api/types.ts";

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
	const { state, setAutoCompaction, setSteeringMode, setFollowUpMode } = useConsole();
	const session = state.session;

	if (session === null) {
		return <p className={styles.empty}>没有正在查看的会话。先在左侧选一个，或新建一个。</p>;
	}

	return (
		<div className={styles.tabBody}>
			<section className={styles.group}>
				<h3 className={styles.groupTitle}>回合之间的行为</h3>
				<Switch
					label="自动压缩"
					checked={session.autoCompactionEnabled}
					hint="上下文接近上限时自己压缩，而不是报错。"
					onChange={(next) => void setAutoCompaction(next)}
				/>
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
				这一页的开关只作用于当前进程，换进程就回到 pi 启动时的样子；它们不会被写进任何文件。
			</p>
		</div>
	);
}
