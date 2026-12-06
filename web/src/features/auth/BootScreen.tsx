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

import { readout, type BootPhase } from "./boot.ts";
import styles from "./BootScreen.module.css";

/** What each line says while it is still waiting, and once it is not. */
const LINES: { key: "bridge" | "session"; label: string; waiting: string; done: string }[] = [
	{ key: "bridge", label: "BRIDGE", waiting: "连接中", done: "已连接" },
	// Not a second request: the payload that answers BRIDGE carries the messages with it.
	{ key: "session", label: "TRANSCRIPT", waiting: "载入上一次对话", done: "已就绪" },
];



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

				{/* The corners are the registered geometry: the edges are a construction line, the
				    four corner marks are what the frame is actually measured by. They land last. */}
				<span className={`${styles.corner} ${styles.cornerTL}`} aria-hidden="true" />
				<span className={`${styles.corner} ${styles.cornerTR}`} aria-hidden="true" />
				<span className={`${styles.corner} ${styles.cornerBR}`} aria-hidden="true" />
				<span className={`${styles.corner} ${styles.cornerBL}`} aria-hidden="true" />

				{/* A title block: the name, the rule under it, and what the frame is holding. */}
				<div className={styles.masthead}>
					<div className={styles.brand}>
						<span className={styles.word}>LitePi</span>
						<span className={styles.engineering}>ENGINEERING</span>
					</div>
					<span className={styles.mastheadRule} aria-hidden="true" />
				</div>

				<div className={styles.lines}>
					{LINES.map((line) => {
						const { done, mark } = readout(line.key, phase);
						return (
							<div className={styles.line} key={line.key}>
								{/* A registration square per line: filled once the line is read, filled
								    dimmer while it is the one being read, an outline before that. */}
								<span className={styles.mark} data-mark={mark} aria-hidden="true" />
								<span className={styles.lineLabel}>{line.label}</span>
								<span className={styles.lineLead} data-done={done ? "true" : "false"} aria-hidden="true" />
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

				{/* One slot on the frame's bottom edge, two meanings. While something is still
				    coming, light travels along it: the reading is in progress. Once the reading is
				    in, the travelling stops and the rule is drawn once, left to right, and stays:
				    the frame is sealed. */}
				{phase === "ready" ? (
					<span className={styles.seal} aria-hidden="true" />
				) : (
					<span className={styles.scan} aria-hidden="true" />
				)}
			</div>
		</div>
	);
}
