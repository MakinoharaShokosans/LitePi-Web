/**
 * The card that stands in for the older half of a conversation.
 *
 * A folded conversation has to look folded: a summary line alone reads as the top of the
 * page, and the reader who scrolled looking for turn 4 has no idea it is one click away.
 * So this is a card — a border, a surface, a count, the range it holds, the question it
 * starts with — and the whole card is the control.
 */

import type { Turn } from "../../api/types.ts";
import styles from "./FoldedTurns.module.css";

export interface FoldedTurnsProps {
	/** The turns behind the card, in order. */
	turns: Turn[];
	/** Whether they are currently drawn under it. */
	open: boolean;
	/** Opens or closes them; the card stays where it is either way. */
	onToggle: () => void;
}

/** The first question of the folded region, cut to one line: the reader's way back in. */
function preview(turn: Turn): string {
	const text = turn.userPrompt.trim().replace(/\s+/g, " ");
	return text.length > 0 ? text : "（压缩摘要）";
}

export function FoldedTurns({ turns, open, onToggle }: FoldedTurnsProps) {
	const first = turns[0];
	const last = turns.at(-1);
	if (first === undefined || last === undefined) return null;
	return (
		<button
			type="button"
			className={styles.card}
			data-open={open ? "true" : undefined}
			aria-expanded={open}
			onClick={onToggle}
		>
			<span className={styles.head}>
				<span className={styles.mark} aria-hidden="true" />
				<span className={styles.title}>
					以上 {turns.length} 轮已收拢
				</span>
				<span className={styles.range}>
					#{first.index}–#{last.index}
				</span>
				<span className={styles.action}>{open ? "收起 ⌃" : "展开全部 ⌄"}</span>
			</span>
			<span className={styles.preview}>从「{preview(first)}」开始</span>
		</button>
	);
}
