/**
 * Holds the entrance in front of the console until it has something true to show.
 *
 * Two timers and a click. A floor, so the frame reads as an entrance instead of a flash of
 * paper; the payload, which is the only thing that ends the wait; and, for a request that is
 * accepted and never answered, the reader's own way in rather than a timer they never asked for.
 */

import { useEffect, useState } from "react";
import type { ConsoleState } from "../../state/console-store.tsx";
import { bootPhase, HANDOVER_MS, liftNow, MIN_BOOT_MS, SLOW_WAIT_MS, type BootPhase } from "./boot.ts";

type Stage = "holding" | "leaving" | "gone";

export interface BootGate {
	/** Mount the frame; it stays through the hand-over, so the shell is already painted under it. */
	show: boolean;
	leaving: boolean;
	phase: BootPhase;
	/** The wait has outlasted any explanation: the frame offers the way in. */
	slowWait: boolean;
	/** Take that way in. */
	enter: () => void;
}

export function useBootGate(state: ConsoleState): BootGate {
	const phase = bootPhase(state);
	const [stage, setStage] = useState<Stage>("holding");
	const [floorReached, setFloorReached] = useState(false);
	const [slowWait, setSlowWait] = useState(false);

	useEffect(() => {
		const floor = window.setTimeout(() => setFloorReached(true), MIN_BOOT_MS);
		return () => window.clearTimeout(floor);
	}, []);

	// Only once the bridge has said who it is: while `bridge` is still up there is no console to
	// enter, so offering "直接进入" there would offer nothing.
	useEffect(() => {
		if (phase !== "session") {
			setSlowWait(false);
			return;
		}
		const timer = window.setTimeout(() => setSlowWait(true), SLOW_WAIT_MS);
		return () => window.clearTimeout(timer);
	}, [phase]);

	const mayLift = liftNow({ phase, floorReached });

	// Two effects, not one: a timer scheduled in the effect that changes `stage` is cleared by
	// that same change, because its cleanup runs on the dependency it just moved.
	useEffect(() => {
		if (!mayLift) return;
		setStage((current) => (current === "holding" ? "leaving" : current));
	}, [mayLift]);

	useEffect(() => {
		if (stage !== "leaving") return;
		const timer = window.setTimeout(() => setStage("gone"), HANDOVER_MS);
		return () => window.clearTimeout(timer);
	}, [stage]);

	const enter = () => setStage((current) => (current === "holding" ? "leaving" : current));

	return { show: stage !== "gone", leaving: stage === "leaving", phase, slowWait, enter };
}
