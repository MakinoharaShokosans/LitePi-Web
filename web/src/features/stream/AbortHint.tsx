/**
 * The first of two Esc presses: says what the second one would do, and vanishes in 2s.
 *
 * The console stops a turn on one click, because a click is deliberate. A key that sits
 * next to every other key press is not, so it asks once — and says the cost out loud.
 */

import styles from "./AbortHint.module.css";

export interface AbortHintProps {
	open: boolean;
	/** How the hint should read: a turn, or a compaction, is what would stop. */
	compacting: boolean;
}

export function AbortHint({ open, compacting }: AbortHintProps) {
	if (!open) return null;
	return (
		<div className={`${styles.hint} anim-two-stroke-quick`} role="status">
			<span className={styles.key}>ESC</span>
			<span>再按一次 Esc 中止{compacting ? "压缩" : "当前回合"}</span>
			<span className={styles.cost}>会丢弃本轮未完成的工具输出</span>
		</div>
	);
}
