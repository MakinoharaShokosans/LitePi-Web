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
 * The ceiling: a bridge that never answers must not keep the page behind an animation. At this
 * point the console is painted anyway, because "connection lost" is then the truth.
 */
export const MAX_BOOT_MS = 4000;

/** The hand-over: the shell is already painted underneath while the frame fades. */
export const HANDOVER_MS = 180;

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

/**
 * Whether the frame may start fading.
 *
 * `ready` is not enough on its own — the floor keeps a fast local bridge from showing an
 * entrance that is over before the four edges have drawn. And the ceiling is not waiting for
 * `ready` at all: a bridge that never answers is the one case where the console must be shown
 * anyway, because "connection lost" is then the truth.
 */
export function liftNow(input: {
	phase: BootPhase;
	floorReached: boolean;
	ceilingReached: boolean;
}): boolean {
	return input.ceilingReached || (input.phase === "ready" && input.floorReached);
}
