/**
 * One row of the transcript, drawn.
 *
 * A row is already grouped by the time it gets here — a run of reads, a run of folds, a
 * folded cluster, or a single entry — so this is the dispatch: which card each kind of
 * entry is painted as, and what it needs from the turn that owns it.
 */

import { ErrorCard } from "./ErrorCard.tsx";
import { Markdown } from "./Markdown.tsx";
import { ThinkingBlock } from "./ThinkingBlock.tsx";
import { ClusterRow } from "./ClusterRow.tsx";
import { CompactionSeam } from "./CompactionSeam.tsx";
import { ToolCallCard } from "./ToolCallCard.tsx";
import { ToolGroup } from "./ToolGroup.tsx";
import type { Row } from "../turn/rows.ts";
import styles from "./EntryRow.module.css";

/** What every row needs from the turn that owns it. */
export interface RowProps {
	streaming: boolean;
	aborted: boolean;
	onRetry: () => void;
	onSwitchModel?: (() => void) | undefined;
}

export function EntryRow({ row, ...props }: RowProps & { row: Row }) {
	const { streaming, aborted, onRetry, onSwitchModel } = props;
	if (row.kind === "reads") return <ToolGroup tools={row.tools} aborted={aborted} />;
	if (row.kind === "seams") return <CompactionSeam entries={row.entries} />;
	if (row.kind === "cluster" || row.kind === "work") {
		return <ClusterRow row={row} animating={streaming} renderStep={(step) => <EntryRow key={step.key} row={step} {...props} />} />;
	}

	const entry = row.entry;
	switch (entry.kind) {
		case "thinking":
			return (
				<ThinkingBlock text={entry.text} {...(entry.streaming === undefined ? {} : { streaming: entry.streaming })} />
			);
		case "markdown":
			return <Markdown text={entry.text} streaming={streaming} />;
		case "tool":
			return <ToolCallCard tool={entry.tool} aborted={aborted} />;
		case "bash":
			return (
				<div className={styles.bashRow}>
					<div className={styles.bashHeader}>
						<span className="mono">$ {entry.command}</span>
						{entry.cancelled ? <span className={styles.bashCancelled}>已中止</span> : null}
						{entry.exitCode === undefined ? null : (
							<span className={styles.bashExit} data-error={entry.exitCode === 0 ? "false" : "true"}>
								exit {entry.exitCode}
							</span>
						)}
					</div>
					{entry.output ? <pre className={styles.bashOutput}>{entry.output}</pre> : null}
				</div>
			);
		case "compaction":
			// Reached only if a seam arrives outside a run; the grouper owns the common path.
			return <CompactionSeam entries={[entry]} />;
		case "notice":
			return (
				<div className={`${styles.noticeRow}${entry.level === "error" ? " anim-micro-shake" : ""}`} data-level={entry.level}>
					<span>{entry.text}</span>
				</div>
			);
		case "error":
			return (
				// A compaction failure has nothing to resend or re-model: the actions would lie.
				<ErrorCard error={entry.error} {...(entry.error.kind === "request" ? { onRetry, onSwitchModel } : {})} />
			);
		default:
			return null;
	}
}
