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

import { EmptyHint } from "../../primitives/index.ts";
import { useConsole } from "../../state/console-store.tsx";
import { Group, PaneNote, Segmented, Switch } from "./controls.tsx";
import styles from "./SettingsDialog.module.css";

const QUEUE_MODES: { value: QueueMode; label: string }[] = [
	{ value: "one-at-a-time", label: "一次一条" },
	{ value: "all", label: "全部" },
];

export function SessionTab() {
	const { state, setAutoCompaction, setSteeringMode, setFollowUpMode } = useConsole();
	const session = state.session;

	if (session === null) {
		return (
			<EmptyHint
				icon="terminal"
				title="没有正在查看的会话"
				hint="在左侧选一个会话，或新建一个。这一页的开关都跟着会话走。"
			/>
		);
	}

	return (
		<div className={`${styles.tabBody} ${styles.paneFill}`}>
			<Group title="回合之间的行为">
				<Switch
					label="自动压缩"
					checked={session.autoCompactionEnabled}
					hint="上下文接近上限时自己压缩，而不是报错。"
					onChange={(next) => void setAutoCompaction(next)}
				/>
			</Group>

			<Group title="排队消息">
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
			</Group>

			<PaneNote>
				这一页的开关只作用于当前进程，换进程就回到 pi 启动时的样子；它们不会被写进任何文件。
			</PaneNote>
		</div>
	);
}
