/**
 * The console's one save affordance: an icon button that says in its glyph whether there
 * is anything to write, breathes while a write is in flight, and draws a check when the
 * write lands.
 *
 * The animation is CSS keyed off a single `data-state` attribute, not a React effect: a
 * re-render in the middle of a save therefore cannot restart or truncate the gesture, and
 * the glyph timeline is a property of the state rather than of a timer someone has to keep
 * in step with the stylesheet.
 */

import type { ReactElement } from "react";
import styles from "./SaveButton.module.css";

export type SaveState = "disabled" | "clean" | "dirty" | "busy" | "saved";

export interface SaveButtonFlags {
	dirty: boolean;
	busy?: boolean;
	saved?: boolean;
	disabled?: boolean;
}

export interface SaveButtonProps extends SaveButtonFlags {
	/** The accessible name, and nothing else: the console's own lead tips are suppressed
	 * inside dialogs, so `title` would be the only label left and it cannot be relied on. */
	label?: string;
	onSave: () => void;
}

/**
 * Which of the five faces the button shows. The order is the whole contract: disabled
 * first (nothing may happen, so nothing may animate), then busy (a write is in flight),
 * then saved (the check still has its 1.4s to finish), then dirty, then clean.
 *
 * `saved` outranks `dirty` because the instant a write lands both are true for a frame,
 * and that frame must not swallow the check. Callers raise `saved` when the write
 * resolves and clear `dirty` on the same update; the animation is the confirmation.
 */
export function saveStateOf({
	dirty,
	busy = false,
	saved = false,
	disabled = false,
}: SaveButtonFlags): SaveState {
	if (disabled) return "disabled";
	if (busy) return "busy";
	if (saved) return "saved";
	if (dirty) return "dirty";
	return "clean";
}

export function SaveButton({
	dirty,
	busy,
	saved,
	disabled,
	label = "保存",
	onSave,
}: SaveButtonProps): ReactElement {
	const state = saveStateOf({ dirty, busy, saved, disabled });

	// `disabled` is the caller's word for "this dialog cannot be written at all", so a save
	// in flight adds its own inertness instead of asking every caller to fold `busy` into
	// `disabled` — that fold would make the state "disabled" and hide the pulse.
	const locked = state === "disabled" || state === "busy";

	return (
		<button
			type="button"
			className={`eng-icon-btn ${styles.button}`}
			data-state={state}
			data-active={dirty ? "true" : undefined}
			disabled={locked}
			aria-label={label}
			aria-busy={state === "busy" ? true : undefined}
			onClick={onSave}
		>
			{/* Drawn here rather than through SvgIcon: the success gesture needs stroke-dash
			    control over the three `save` strokes and a check that is not in that glyph, and
			    SvgIcon exposes no per-element hooks. The geometry is SvgIcon's, on its 24-unit
			    grid, minus the faint second stroke of the standalone `check` icon. */}
			<svg
				width={15}
				height={15}
				viewBox="0 0 24 24"
				fill="none"
				stroke="currentColor"
				strokeWidth={1.5}
				strokeLinecap="square"
				strokeLinejoin="miter"
				aria-hidden
			>
				<g className={styles.saveGlyph}>
					<path d="M12 3.5v10" />
					<polyline points="7.5 9.5 12 14 16.5 9.5" />
					<path className={styles.tray} d="M4.5 15.5v4.5h15v-4.5" />
				</g>
				<g className={styles.checkGlyph}>
					<polyline points="4 12.5 9.5 18 20 6.5" />
				</g>
			</svg>
		</button>
	);
}
