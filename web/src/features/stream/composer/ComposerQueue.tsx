/**
 * Prompts queued behind the running turn, drawn by the strip above the field.
 *
 * The console owns the queue — it survives a stopped process and stays editable — so this
 * module owns only the composer's side of it: which store calls the strip's buttons reach.
 * The send mode itself lives with the draft, because sending is what it changes.
 */

import { useConsole } from "../../../state/console-store.tsx";
import { QueueStrip } from "../QueueStrip.tsx";

export interface ComposerQueueProps {
	/** How the next send behaves while a turn runs: queued locally, or steered in. */
	mode: "steer" | "followUp";
	onModeChange: (mode: "steer" | "followUp") => void;
}

export function ComposerQueue({ mode, onModeChange }: ComposerQueueProps) {
	const { state, queueRemove, queueUpdate, queueClear, queueFlush } = useConsole();

	return (
		<QueueStrip
			items={state.localQueue}
			running={state.running}
			mode={mode}
			onModeChange={onModeChange}
			onRemove={queueRemove}
			onUpdate={queueUpdate}
			onClear={queueClear}
			onFlush={() => void queueFlush()}
		/>
	);
}
