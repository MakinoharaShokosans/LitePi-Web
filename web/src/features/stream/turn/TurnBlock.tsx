/**
 * One numbered turn: the question it answers, the rows it produced, and what it offers
 * when it is done.
 *
 * A turn is the unit the console streams into, so this is where the row list for a turn is
 * built — `toRows` on the turn's entries, one row each down the page.
 */

import { memo, useCallback, useMemo } from "react";
import type { Turn } from "../../../api/types.ts";
import { EntryRow } from "../entry/EntryRow.tsx";
import { toRows } from "./rows.ts";
import { TurnActions } from "./TurnActions.tsx";
import { formatTurnElapsed, isSeamOnlyTurn } from "./turnFacts.ts";
import { foldDelivery } from "./rows.ts";
import styles from "./TurnBlock.module.css";

export interface TurnBlockProps {
	turn: Turn;
	/** Draws question, one line of work and the answer: every turn but the newest. */
	deliveryOnly: boolean;
	now: number;
	running: boolean;
	onFork: (turn: Turn) => void;
	onResend: (text: string) => void;
	/** Absent when the composer has no model picker to open: the card then hides its button. */
	onSwitchModel?: (() => void) | undefined;
	onShowDiff: (path: string) => void;
	onRevert: (path: string) => void;
}

/**
 * One numbered turn. Memoized on the turn object: the reducer replaces only the turn that
 * changed, so streaming into the last one leaves the fifty above it untouched.
 */
export const TurnBlock = memo(
	function TurnBlock({
		turn,
		deliveryOnly,
		now,
		running,
		onFork,
		onResend,
		onSwitchModel,
		onShowDiff,
		onRevert,
	}: TurnBlockProps) {
		const streaming = turn.status === "streaming";
		const rows = useMemo(() => {
			const built = toRows(turn.entries);
			// A past turn is read for what it delivered; only the newest one is watched.
			return deliveryOnly ? foldDelivery(built) : built;
		}, [turn.entries, deliveryOnly]);
		const elapsedLabel = formatTurnElapsed(turn, now);
		const statusLabel = streaming ? "推理中" : turn.status === "error" ? "异常" : "完成";
		const retry = useCallback(() => onResend(turn.userPrompt), [onResend, turn.userPrompt]);
		const seamOnly = isSeamOnlyTurn(turn);

		return (
			<section className={styles.turnBlock} data-seam={seamOnly ? "true" : undefined}>
				{turn.userPrompt.trim() ? (
					<div className={styles.userPromptRow}>
						<div className={styles.userPromptBox}>{turn.userPrompt}</div>
					</div>
				) : null}

				{seamOnly ? null : (
					<div className={styles.turnHeader}>
						<span>
							#{turn.index} · {statusLabel}
							{turn.model ? ` · ${turn.model}` : ""}
							{turn.aborted ? " · 已手动中止" : ""}
						</span>
						{elapsedLabel ? <span className="tabular">{elapsedLabel}</span> : null}
					</div>
				)}

				{rows.map((row) => (
					<EntryRow
						key={row.key}
						row={row}
						streaming={streaming}
						aborted={turn.aborted === true}
						onRetry={retry}
						onSwitchModel={onSwitchModel}
					/>
				))}

				{streaming ? (
					<div className={styles.streamingLoader}>
						<span className={`${styles.loaderRing} anim-spin`} aria-hidden="true" />
						<span>{running ? "推理执行中..." : "收尾中..."}</span>
					</div>
				) : null}

				{seamOnly ? null : (
					<TurnActions
						turn={turn}
						onFork={() => onFork(turn)}
						onResend={() => onResend(turn.userPrompt)}
						onViewDiff={onShowDiff}
						onRevert={onRevert}
					/>
				)}
			</section>
		);
	},
	(previous, next) =>
		previous.turn === next.turn &&
		previous.deliveryOnly === next.deliveryOnly &&
		previous.running === next.running &&
		(previous.turn.status !== "streaming" || previous.now === next.now),
);
