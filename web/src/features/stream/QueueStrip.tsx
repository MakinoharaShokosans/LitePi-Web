/**
 * The queue, shown above the composer while a turn runs.
 *
 * pi holds prompts in two lists: steer messages are inserted into the running turn,
 * follow-ups wait for it to finish. The counts used to live only in the inspector; here
 * the messages themselves are named, the mode of the next send is explicit, and the
 * queue can be dropped.
 */

import { SvgIcon, useLeadTip } from "../../primitives/index.ts";
import styles from "./QueueStrip.module.css";

export interface QueueStripProps {
	steering: string[];
	followUp: string[];
	running: boolean;
	/** How the composer will send the next message while a turn runs. */
	mode: "steer" | "followUp";
	onModeChange: (mode: "steer" | "followUp") => void;
	onClear: () => void;
}

/** The first line of a queued prompt, short enough for one row. */
function preview(text: string): string {
	const line = text.split("\n").find((candidate) => candidate.trim().length > 0) ?? "";
	return line.length > 96 ? `${line.slice(0, 96)}…` : line;
}

export function QueueStrip({ steering, followUp, running, mode, onModeChange, onClear }: QueueStripProps) {
	const clearTip = useLeadTip("清空排队与插入的消息");
	const total = steering.length + followUp.length;
	if (!running && total === 0) return null;

	return (
		<div className={styles.strip}>
			{running ? (
				<div className={styles.modeRow}>
					<span className={styles.modeLabel}>回合运行中，回车</span>
					<div className={styles.modes} role="group" aria-label="运行中发送方式">
						<button
							type="button"
							className={styles.mode}
							data-active={mode === "steer" ? "true" : "false"}
							onClick={() => onModeChange("steer")}
						>
							立即插入
						</button>
						<button
							type="button"
							className={styles.mode}
							data-active={mode === "followUp" ? "true" : "false"}
							onClick={() => onModeChange("followUp")}
						>
							等本轮结束
						</button>
					</div>
				</div>
			) : null}

			{steering.length > 0 ? (
				<div className={styles.group}>
					<span className={styles.groupLabel}>插入当前回合</span>
					{steering.map((text, index) => (
						<span key={`steer-${index}`} className={styles.item}>
							{preview(text)}
						</span>
					))}
				</div>
			) : null}

			{followUp.length > 0 ? (
				<div className={styles.group}>
					<span className={styles.groupLabel}>本轮结束后发送</span>
					{followUp.map((text, index) => (
						<span key={`follow-${index}`} className={styles.item}>
							{preview(text)}
						</span>
					))}
				</div>
			) : null}

			{total > 0 ? (
				<button type="button" className={styles.clear} onClick={onClear} {...clearTip}>
					<SvgIcon name="close" size={10} />
					清空 {total}
				</button>
			) : null}
		</div>
	);
}
