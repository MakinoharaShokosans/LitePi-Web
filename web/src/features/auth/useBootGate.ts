/**
 * Holds the entrance in front of the console until it has something true to show.
 *
 * Three things move: the payload landing (`phase === "ready"`), a floor so the frame reads as an
 * entrance instead of a flash of paper, and a ceiling so a bridge that never answers cannot keep
 * the console hidden — past that point "connection lost" is the honest thing on screen.
 */

import { useEffect, useState } from "react";
import type { ConsoleState } from "../../state/console-store.tsx";
import { bootPhase, HANDOVER_MS, liftNow, MAX_BOOT_MS, MIN_BOOT_MS, type BootPhase } from "./boot.ts";

type Stage = "holding" | "leaving" | "gone";

export interface BootGate {
	/** Mount the frame; it stays through the hand-over, so the shell is already painted under it. */
	show: boolean;
	leaving: boolean;
	phase: BootPhase;
}

export function useBootGate(state: ConsoleState): BootGate {
	const phase = bootPhase(state);
	const [stage, setStage] = useState<Stage>("holding");
	const [floorReached, setFloorReached] = useState(false);
	const [ceilingReached, setCeilingReached] = useState(false);

	useEffect(() => {
		const floor = window.setTimeout(() => setFloorReached(true), MIN_BOOT_MS);
		const ceiling = window.setTimeout(() => setCeilingReached(true), MAX_BOOT_MS);
		return () => {
			window.clearTimeout(floor);
			window.clearTimeout(ceiling);
		};
	}, []);

	const mayLift = liftNow({ phase, floorReached, ceilingReached });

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

	return { show: stage !== "gone", leaving: stage === "leaving", phase };
}
