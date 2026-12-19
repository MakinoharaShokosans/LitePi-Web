/**
 * The idle screen: nothing on screen to read, so it says what the next click does — in words.
 *
 * It draws no buttons. The rail already holds ＋, the project rows and the session rows, and the
 * four that used to sit here (resume, new, discard the empty one, another project) were a second
 * way to ask the same questions, from a place that could not show which project they applied to.
 * What is left is the canvas, the workspace it belongs to, one line of state, and the three
 * starters, which only fill the draft — a starter sent with no conversation open creates one.
 */

import { useConsole } from "../../../state/console-store.tsx";
import { EmptySurveyCanvas } from "./EmptySurveyCanvas.tsx";
import { emptyStateLine, movedToTrash, TRASHED_NOTE } from "./empty-state.ts";
import styles from "./EmptyTranscript.module.css";

export function EmptyTranscript() {
	const { state } = useConsole();
	const trashed = movedToTrash(state.preflight?.changes ?? []);

	return (
		<div className={styles.page}>
			<EmptySurveyCanvas projectName={state.project?.name}>
				<span className={styles.status}>{emptyStateLine(state)}</span>
				{trashed ? <p className={styles.note}>{TRASHED_NOTE}</p> : null}
			</EmptySurveyCanvas>
		</div>
	);
}
