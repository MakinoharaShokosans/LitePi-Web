/**
 * Prompts waiting for this turn to end, shown above the composer.
 *
 * They are held by the console rather than by pi, so each one can still be edited or
 * dropped, and a stopped process does not take them with it. Selecting 立即插入 hands the
 * next message to the running turn instead, which cannot be taken back — the strip says so
 * once, where the mode is chosen.
 *
 * The cards are laid out as a deck: the oldest sits furthest back, narrower and dimmer, and
 * each new prompt lands on top of it. A queue is a pile of things you wrote and have not sent
 * yet, and the pile's depth is the one thing its length should be readable as at a glance.
 */

import { type CSSProperties, useState } from "react";
import { SvgIcon, useLeadTip } from "../../../primitives/index.ts";
import type { QueueItem } from "../../../state/console-store.tsx";
import styles from "./QueueStrip.module.css";

export interface QueueStripProps {
	items: QueueItem[];
	running: boolean;
	/** How the composer will send the next message while a turn runs. */
	mode: "steer" | "followUp";
	onModeChange: (mode: "steer" | "followUp") => void;
	onRemove: (id: string) => void;
	onUpdate: (id: string, text: string) => void;
	onClear: () => void;
	/** Sends every queued follow-up, in order, once the turn is over. */
	onFlush: () => void;
}

/** How many cards the deck fans out before the rest reuse the deepest step. */
const DECK_DEPTH = 3;

/** The first line of a queued prompt, short enough for one row. */
function preview(text: string): string {
	const line = text.split("\n").find((candidate) => candidate.trim().length > 0) ?? "";
	return line.length > 96 ? `${line.slice(0, 96)}…` : line;
}

export function QueueStrip({ items, running, mode, onModeChange, onRemove, onUpdate, onClear, onFlush }: QueueStripProps) {
	const clearTip = useLeadTip("清空本地队列");
	const flushTip = useLeadTip("本轮结束后才能全部发送");
	/** Id of the row being edited in place; the strip owns it so one row stays open. */
	const [editing, setEditing] = useState<string | null>(null);
	const [draft, setDraft] = useState("");

	if (!running && items.length === 0) return null;

	const commit = () => {
		if (editing !== null && draft.trim().length > 0) onUpdate(editing, draft.trim());
		setEditing(null);
	};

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
					{/* Said once, next to the choice, not in a dialog per message. */}
					{mode === "steer" ? <span className={styles.warn}>立即插入不可撤回，会进入当前回合</span> : null}
				</div>
			) : null}

			{items.length > 0 ? (
				<div className={styles.group}>
					<div className={styles.groupHead}>
						<span className={styles.groupLabel}>本轮结束后发送</span>
						<span className={styles.groupCount}>{items.length} 条</span>
					</div>
					<div className={styles.deck}>
						{items.map((item, index) =>
							editing === item.id ? (
								<div
									key={item.id}
									className={styles.card}
									data-editing="true"
									style={{ "--depth": 0 } as CSSProperties}
								>
									<input
										className={styles.editorInput}
										value={draft}
										onChange={(event) => setDraft(event.target.value)}
										onKeyDown={(event) => {
											if (event.key === "Enter") commit();
											else if (event.key === "Escape") {
												event.preventDefault();
												setEditing(null);
											}
										}}
										aria-label={`编辑第 ${index + 1} 条排队消息`}
										autoFocus
									/>
									<button type="button" className={styles.rowAction} onClick={commit}>
										保存
									</button>
								</div>
							) : (
								<div
									key={item.id}
									className={styles.card}
									/* The newest prompt is the front of the pile; the rest step back. */
									style={{ "--depth": Math.min(DECK_DEPTH, items.length - 1 - index) } as CSSProperties}
								>
									{/* The text leads: a queue is what you wrote, and the counters are
									    what the console knows about it. */}
									<button
										type="button"
										className={styles.itemText}
										title="点击编辑这条排队消息"
										onClick={() => {
											setEditing(item.id);
											setDraft(item.text);
										}}
									>
										{preview(item.text)}
									</button>
									<span className={styles.itemMode} data-mode={item.mode}>
										{item.mode === "steer" ? "立即插入" : "等本轮结束"}
									</span>
									<span className={styles.itemIndex}>第 {index + 1} 条</span>
									<button
										type="button"
										className={styles.rowAction}
										aria-label={`删除第 ${index + 1} 条排队消息`}
										onClick={() => onRemove(item.id)}
									>
										<SvgIcon name="close" size={12} />
									</button>
								</div>
							),
						)}
					</div>
				</div>
			) : null}

			{items.length > 0 ? (
				<div className={styles.bulk}>
					<button type="button" className={styles.clear} onClick={onFlush} disabled={running} {...flushTip}>
						全部发送
					</button>
					<button type="button" className={styles.clear} onClick={onClear} {...clearTip}>
						<SvgIcon name="close" size={12} />
						清空 {items.length}
					</button>
				</div>
			) : null}
		</div>
	);
}
