/**
 * One numbered turn: the question it answers, the rows it produced, and what it offers
 * when it is done.
 *
 * A turn is the unit the console streams into, so this is where the row list for a turn is
 * built — `toRows` on the turn's entries, one row each down the page.
 */

import { memo, useCallback, useMemo, useState } from "react";
import type { Turn } from "../../../api/types.ts";
import { EntryRow } from "../entry/EntryRow.tsx";
import { toRows } from "./rows.ts";
import { TurnActions } from "./TurnActions.tsx";
import { ImagePreview } from "../ImagePreview.tsx";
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
		const allRows = useMemo(() => toRows(turn.entries), [turn.entries]);
		const rows = useMemo(() => (deliveryOnly ? foldDelivery(allRows) : allRows), [allRows, deliveryOnly]);
		const elapsedLabel = formatTurnElapsed(turn, now);
		const statusLabel = streaming ? "推理中" : turn.status === "error" ? "异常" : "完成";
		const retry = useCallback(() => onResend(turn.userPrompt), [onResend, turn.userPrompt]);
		const seamOnly = isSeamOnlyTurn(turn);
		const [previewImage, setPreviewImage] = useState<import("../../../api/types.ts").ImageAttachment | null>(null);

		return (
			<section className={styles.turnBlock} data-seam={seamOnly ? "true" : undefined}>
				<div className={styles.turnContent}>
				{turn.userPrompt.trim() || turn.promptImages?.length ? (
					<div className={styles.userPromptRow}>
						<div className={styles.userPromptBox}>{turn.userPrompt}</div>
						{turn.promptImages?.length ? (
							<div className={styles.promptImages}>
								{turn.promptImages.map((image, index) => (
									<button
										key={`${turn.id}_image_${index}`}
										type="button"
										className={styles.promptImage}
										onClick={() => setPreviewImage(image)}
										aria-label={`查看提问中的${image.name}`}
									>
										<img src={`data:${image.mimeType};base64,${image.data}`} alt={image.name} />
									</button>
								))}
							</div>
						) : null}
					</div>
				) : null}

				{seamOnly ? null : (
					<div className={styles.turnHeader}>
						<span>
							{statusLabel}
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

				{previewImage !== null ? (
					<ImagePreview
						src={`data:${previewImage.mimeType};base64,${previewImage.data}`}
						name={previewImage.name}
						onClose={() => setPreviewImage(null)}
					/>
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
				</div>
			</section>
		);
	},
	(previous, next) =>
		previous.turn === next.turn &&
		previous.deliveryOnly === next.deliveryOnly &&
		previous.running === next.running &&
		(previous.turn.status !== "streaming" || previous.now === next.now),
);
