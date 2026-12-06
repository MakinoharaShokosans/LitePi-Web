/**
 * What the boot screen shows, and how long it is allowed to stay.
 *
 * The console cannot paint its real state until the first payload lands, and what it paints
 * without one is a lie: "LINK LOST" and an empty sidebar over a bridge that simply had not
 * answered yet. A tab that came from a cookie has nothing to ask the user, so the honest thing
 * on screen is the entrance, held until there is a conversation behind it.
 */

/**
 * The floor: long enough for the four edges to finish drawing (about 430ms with the stagger),
 * so the frame never appears already finished.
 */
export const MIN_BOOT_MS = 520;

/**
 * The hand-over.
 *
 * Not a fade for its own sake: the two lines have just turned to 已连接 and 已就绪, and this is the
 * beat in which that is read before the frame goes. Shorter and the success signal is a smear.
 */
export const HANDOVER_MS = 480;

/**
 * How long a wait stops being self-explanatory.
 *
 * The frame stays until something is on screen, and normally something is: a bridge that
 * answers, or the demo transcript the probe settles for when none does. A request that is
 * accepted and never answered is the one wait with no end, so past this the frame hands the
 * reader the way in rather than sitting on it.
 */
export const SLOW_WAIT_MS = 12_000;

export type BootPhase = "bridge" | "session" | "ready";

/**
 * Which line the boot screen is on.
 *
 * `bridge` asks who is answering at all (the cookie question); `session` waits for the payload
 * that carries the last conversation with it — the transcript is not a second request, it rides
 * in the same payload; `ready` is the frame saying so before it fades.
 */
export function bootPhase(state: { authKnown: boolean; paintedOnce: boolean }): BootPhase {
	if (!state.authKnown) return "bridge";
	return state.paintedOnce ? "ready" : "session";
}

/** A line's marker in the readout: in, being read, or not reached yet. */
export type LineMark = "done" | "reading" | "pending";

export type BootLine = "bridge" | "session";

/**
 * What one line of the readout says.
 *
 * `done` is whether the value is in; `mark` is the column of squares, which is the one place
 * that shows *which* line is being waited on — the two lines turn from pending to reading to
 * done in order, and a frame that flipped them all at once would be reporting a result without
 * having shown the reading.
 */
export function readout(line: BootLine, phase: BootPhase): { done: boolean; mark: LineMark } {
	const done = line === "bridge" ? phase !== "bridge" : phase === "ready";
	const waitingOn: BootLine = phase === "bridge" ? "bridge" : "session";
	const reading = !done && line === waitingOn;
	return { done, mark: done ? "done" : reading ? "reading" : "pending" };
}

/**
 * Whether the frame may start fading.
 *
 * Only on a payload. The floor is the other condition — a fast local bridge would otherwise
 * show an entrance that is over before the four edges have drawn — and there is deliberately no
 * ceiling: a console that is still connecting has nothing to show but the bars of a shell
 * waiting for data, so the entrance is the honest screen until the data is there. What ends a
 * bridge-less wait is not a timer on the frame but the probe settling for the demo, which is a
 * payload like any other; what ends an unanswered one is the reader's own click.
 */
export function liftNow(input: { phase: BootPhase; floorReached: boolean }): boolean {
	return input.phase === "ready" && input.floorReached;
}
