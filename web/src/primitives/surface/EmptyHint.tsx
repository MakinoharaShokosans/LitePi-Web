import styles from "./EmptyHint.module.css";
import { SvgIcon } from "../SvgIcon";
import type { SvgIconName } from "../SvgIcon";

export interface EmptyHintProps {
	/** One glyph for what is missing: a book for skills, a plug for MCP servers. */
	icon: SvgIconName;
	/** What is missing, in three or four words. */
	title: string;
	/** What to do about it: the file to create, the command to run. */
	hint?: string;
}

/**
 * The empty pane of a reading section: an icon and a sentence, centred.
 *
 * A pane that can be empty should say so in the middle of itself. A line of grey text
 * pinned to the top of an otherwise blank panel reads as a pane that has not loaded.
 */
export function EmptyHint({ icon, title, hint }: EmptyHintProps) {
	return (
		<div className={styles.empty}>
			<SvgIcon name={icon} size={26} className={styles.icon} />
			<span className={styles.title}>{title}</span>
			{hint === undefined ? null : <span className={styles.hint}>{hint}</span>}
		</div>
	);
}
