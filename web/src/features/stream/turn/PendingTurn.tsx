/**
 * The card that stands between two turns while the next one is being set up.
 *
 * A send is not instant: the prompt goes to the bridge, pi starts, and the first frame has
 * not arrived. With nothing on screen that gap reads as a finished conversation, so this card
 * hangs off the turn above it — the thread says the conversation continues, the bars say it is
 * working, the seconds say it has not hung, and the sweep under it says the wait is bounded
 * by the turn, not by the reader.
 *
 * It is drawn in the same glass as the composer's menus: the wait is transient, and a frame in
 * the same material as the field makes that legible without a label saying so.
 */

import { useEffect, useState } from "react";
import styles from "./PendingTurn.module.css";

export interface PendingTurnProps {
	/** The number the turn will carry once it exists. */
	index: number;
}

export function PendingTurn({ index }: PendingTurnProps) {
	const [since] = useState(() => Date.now());
	const [now, setNow] = useState(since);

	useEffect(() => {
		const timer = window.setInterval(() => setNow(Date.now()), 250);
		return () => window.clearInterval(timer);
	}, []);

	const seconds = Math.max(0, now - since) / 1000;

	return (
		// role=status is announced once; the elapsed counter changes every 250ms and would be
		// read out just as often, so only the sentence is live.
		<div className={styles.pending} role="status">
			<span className={styles.thread} aria-hidden="true" />
			<div className={styles.card}>
				<span className={styles.bars} aria-hidden="true">
					<span className={styles.bar} />
					<span className={styles.bar} />
					<span className={styles.bar} />
				</span>
				<span className={styles.number}>#{index}</span>
				<span className={styles.text}>正在准备这一轮…</span>
				<span className={styles.elapsed} aria-hidden="true">
					{seconds < 10 ? seconds.toFixed(1) : Math.round(seconds)}s
				</span>
				<span className={styles.sweep} aria-hidden="true" />
			</div>
		</div>
	);
}
