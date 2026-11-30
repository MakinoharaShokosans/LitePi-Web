/**
 * The four shapes every settings pane is built out of.
 *
 * They used to live as private functions inside the pane that needed them first: 会话 grew its
 * own switch and its own segmented control, 外观 copied the segmented markup by hand, and the
 * two drifted — one showed selection as a filled knob, the other as an underline, so two
 * controls of the same weight looked like two different kinds of thing. One switch and one
 * segmented control, in one place, is the whole point of this file.
 *
 * The spec-sheet grid these shapes are drawn on (label and hint on the left, control on the
 * right) is SettingsControls.module.css, and every pane is a column of rows in it. The note
 * that closes a pane belongs to the pane's own frame, so it comes from the dialog shell.
 */

import type { ReactNode } from "react";

import styles from "./SettingsControls.module.css";
import shellStyles from "./SettingsDialog.module.css";

/** A titled block of rows. The title is quieter than the rows it covers, never louder. */
export function Group({ title, children }: { title: string; children: ReactNode }) {
	return (
		<section className={styles.group}>
			<h3 className={styles.groupTitle}>{title}</h3>
			<div className={styles.groupCard}>{children}</div>
		</section>
	);
}

/** One row: a label, an optional sentence under it, and the control on the right. */
export function Row({
	label,
	hint,
	children,
}: {
	label: string;
	hint?: string;
	children?: ReactNode;
}) {
	return (
		<div className={styles.row}>
			<div className={styles.rowText}>
				<span className={styles.rowLabel}>{label}</span>
				{hint === undefined ? null : <span className={styles.rowHint}>{hint}</span>}
			</div>
			{children}
		</div>
	);
}

/**
 * What a switch says about itself.
 *
 * Three answers, not two: `undefined` means pi has not reported the state, and calling that
 * 关 would be the console inventing a fact about a process it cannot see.
 */
export function switchStateText(checked: boolean | undefined): string {
	if (checked === undefined) return "未告知";
	return checked ? "开" : "关";
}

/**
 * A switch whose value pi may not have reported yet.
 *
 * `undefined` is a third state, not `false`: the console has not been told what the process
 * is doing, so the control is disabled and says 未告知 instead of claiming 关.
 */
export function Switch({
	label,
	hint,
	checked,
	onChange,
}: {
	label: string;
	hint?: string;
	checked: boolean | undefined;
	onChange: (next: boolean) => void;
}) {
	return (
		<div className={styles.row}>
			<div className={styles.rowText}>
				<span className={styles.rowLabel}>{label}</span>
				{hint === undefined ? null : <span className={styles.rowHint}>{hint}</span>}
			</div>
			<button
				type="button"
				role="switch"
				aria-checked={checked === true}
				aria-label={label}
				disabled={checked === undefined}
				className={styles.switch}
				data-on={checked === true}
				onClick={() => onChange(checked !== true)}
			>
				<span className={styles.switchTrack}>
					<span className={styles.switchKnob} />
				</span>
				<span className={styles.switchText}>{switchStateText(checked)}</span>
			</button>
		</div>
	);
}

/** A choice of two or three answers, drawn as one bordered track of equal segments. */
export function Segmented<T extends string>({
	label,
	hint,
	value,
	options,
	onChange,
}: {
	label: string;
	hint?: string;
	value: T | undefined;
	options: readonly { value: T; label: string }[];
	onChange: (next: T) => void;
}) {
	return (
		<div className={styles.row}>
			<div className={styles.rowText}>
				<span className={styles.rowLabel}>{label}</span>
				{hint === undefined ? null : <span className={styles.rowHint}>{hint}</span>}
			</div>
			<div className={styles.segmented} role="group" aria-label={label}>
				{options.map((option) => (
					<button
						key={option.value}
						type="button"
						disabled={value === undefined}
						data-active={value === option.value}
						/* The selected segment is the answer to the question in the row label, so it
						   is a pressed toggle rather than a link that happens to look different. */
						aria-pressed={value === option.value}
						onClick={() => onChange(option.value)}
					>
						{option.label}
					</button>
				))}
			</div>
		</div>
	);
}

/** A short state word: 已启用, 手动, 未启用. Amber is for the one that can hurt. */
export function Badge({
	state = "plain",
	children,
}: {
	state?: "plain" | "trusted" | "declined" | "caution";
	children: ReactNode;
}) {
	return (
		<span className={styles.badge} data-state={state}>
			{children}
		</span>
	);
}

/**
 * The last line of a pane: what this page does and does not write.
 *
 * It is pinned to the bottom of the pane rather than left trailing under the last row, so a
 * three-row pane reads as a finished sheet instead of a page that ran out of content.
 */
export function PaneNote({ children }: { children: ReactNode }) {
	return <p className={shellStyles.paneNote}>{children}</p>;
}
