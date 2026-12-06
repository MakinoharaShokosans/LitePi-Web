/**
 * The entrance: a blueprint frame that draws itself while the bridge is asked who it is and
 * what was last on screen.
 *
 * It stands in front of the console for the one moment the console has nothing true to say —
 * before the first payload, when the shell would paint "LINK LOST" and an empty sidebar over a
 * bridge that had not answered yet. Two lines, both real: who is answering, and whether the
 * conversation is in hand. The transcript arrives inside that payload, so the second line is
 * also the whole of the preload, and turning to 已连接 / 已就绪 is the signal to read before the
 * frame goes — the frame does not lift without it.
 */

import type { BootPhase } from "./boot.ts";
import styles from "./BootScreen.module.css";

/** What each line says while it is still waiting, and once it is not. */
const LINES: { key: "bridge" | "session"; label: string; waiting: string; done: string }[] = [
	{ key: "bridge", label: "BRIDGE", waiting: "连接中", done: "已连接" },
	// Not a second request: the payload that answers BRIDGE carries the messages with it.
	{ key: "session", label: "TRANSCRIPT", waiting: "载入上一次对话", done: "已就绪" },
];

function reached(line: (typeof LINES)[number]["key"], phase: BootPhase): boolean {
	if (line === "bridge") return phase !== "bridge";
	return phase === "ready";
}

export function BootScreen({
	phase,
	leaving,
	slowWait,
	onEnter,
}: {
	phase: BootPhase;
	leaving: boolean;
	slowWait: boolean;
	onEnter: () => void;
}) {
	return (
		<div className={styles.screen} data-leaving={leaving ? "true" : "false"} role="status" aria-busy="true">
			<div className={styles.frame}>
				{/* Four ticks, drawn outward from the corners: a frame being ruled, not a card
				    appearing. Each edge is its own element so the draw order can be staggered. */}
				<span className={`${styles.tick} ${styles.tickTop}`} aria-hidden="true" />
				<span className={`${styles.tick} ${styles.tickRight}`} aria-hidden="true" />
				<span className={`${styles.tick} ${styles.tickBottom}`} aria-hidden="true" />
				<span className={`${styles.tick} ${styles.tickLeft}`} aria-hidden="true" />

				<div className={styles.brand}>
					<span className={styles.word}>LitePi</span>
					<span className={styles.engineering}>ENGINEERING</span>
				</div>

				<div className={styles.lines}>
					{LINES.map((line) => {
						const done = reached(line.key, phase);
						return (
							<div className={styles.line} key={line.key}>
								<span className={styles.lineLabel}>{line.label}</span>
								<span className={styles.lineLead} aria-hidden="true" />
								<span className={styles.lineState} data-done={done ? "true" : "false"}>
									{done ? line.done : line.waiting}
								</span>
							</div>
						);
					})}
				</div>

				{/* A request that is accepted and never answered has no end, so the wait does not
				    pretend otherwise: one line, and the way in. */}
				{slowWait && !leaving ? (
					<div className={styles.slow}>
						<span>仍在等待回应…</span>
						<button type="button" className={styles.enter} onClick={onEnter}>
							直接进入
						</button>
					</div>
				) : null}

				{/* The scan only exists while something is still coming: a finished boot is still. */}
				{phase === "ready" ? null : <span className={styles.scan} aria-hidden="true" />}
			</div>
		</div>
	);
}
