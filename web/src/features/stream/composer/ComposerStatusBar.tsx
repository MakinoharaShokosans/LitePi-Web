/**
 * The band across the top of the prompt card: a quiet state label, a breathing wave, and the
 * pebble that decides what Enter does.
 */

import styles from "./ComposerStatusBar.module.css";

/** How the next send behaves while a turn runs. */
export type SendMode = "steer" | "followUp";

const MODES: { value: SendMode; label: string }[] = [
	{ value: "steer", label: "立即插入" },
	{ value: "followUp", label: "等本轮结束" },
];

export interface ComposerStatusBarProps {
	/** A turn is streaming, so steering is the interesting option. */
	running: boolean;
	/** A prompt left the field and has not been acknowledged yet. */
	pending: boolean;
	process: "stopped" | "running";
	/** A key landed in the field within the last moment: the bead leans in and the bars speed up. */
	typing: boolean;
	mode: SendMode;
	onModeChange: (mode: SendMode) => void;
}

/** The compact state labels shown above the composer. */
export function statusOf(running: boolean, pending: boolean, _process: "stopped" | "running"): [string, string] {
	return [running || pending ? "MISSION" : "READY", ""];
}

export function ComposerStatusBar({ running, pending, process, typing, mode, onModeChange }: ComposerStatusBarProps) {
	const [headline] = statusOf(running, pending, process);
	// Paused is the console's own word for "nothing is streaming": the bead turns sage and the
	// shimmer stops, which is how the card reads as asleep rather than as stuck.
	const paused = !running && !pending;

	return (
		<div className={styles.bar} data-paused={paused ? "true" : "false"} data-typing={typing ? "true" : "false"}>
			<div className={styles.cluster}>
				<div className={styles.text}>
					<span className={styles.title}>{headline}</span>
					<span className={styles.wave} aria-hidden="true">
						<i />
						<i />
						<i />
					</span>
				</div>
			</div>

			<div className={styles.policy}>
				<div className={styles.well} role="group" aria-label="发送策略">
					<span className={styles.thumb} data-at={mode} aria-hidden="true" />
					{MODES.map((option) => (
						<button
							key={option.value}
							type="button"
							className={styles.segment}
							data-active={mode === option.value ? "true" : "false"}
							aria-pressed={mode === option.value}
							onClick={() => onModeChange(option.value)}
						>
							{option.label}
						</button>
					))}
				</div>
			</div>
		</div>
	);
}
