/**
 * The row that stands between two turns while the next one is being set up.
 *
 * A send is not instant: the prompt goes to the bridge, pi starts, and the first frame has
 * not arrived. With nothing on screen that gap reads as a finished conversation, so this row
 * hangs off the turn above it — the thread says the conversation continues, the ring says it
 * is working, the seconds say it has not hung.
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
			<span className={styles.head}>
				<span className={`${styles.ring} anim-spin`} aria-hidden="true" />
				<span className={styles.number}>#{index}</span>
				<span className={styles.text}>正在准备这一轮…</span>
				<span className={styles.elapsed} aria-hidden="true">
					{seconds < 10 ? seconds.toFixed(1) : Math.round(seconds)}s
				</span>
			</span>
		</div>
	);
}
