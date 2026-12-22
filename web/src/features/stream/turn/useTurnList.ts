/**
 * The turn list's live state: the clock that keeps elapsed labels honest, the scroll anchor
 * that decides whether the view follows the newest row, which turn is current, and which dot
 * the rail is hovering.
 *
 * All of it is view state about a list that grows underneath it, so it lives together: a
 * turn streaming into the list re-pins the scroll, moves the active dot, and restarts the
 * clock in the same frame.
 */

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import type { Turn } from "../../../api/types.ts";
import { nodeWindow, tailStreamSignature, type TurnWindow } from "./turnFacts.ts";

/** Explicit navigation is smooth unless the reader asked the browser to reduce motion. */
function scrollBehavior(): ScrollBehavior {
	return window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
}

export interface TurnListState {
	/** The scrolling viewport; the scrollbar primitive renders into it. */
	scrollVpRef: RefObject<HTMLDivElement | null>;
	/** The mounted node of every turn, for jumping to one. */
	turnRefs: RefObject<Map<string, HTMLElement>>;
	/** What "now" is for the streaming turn's elapsed label, refreshed while it runs. */
	now: number;
	showJumpBottom: boolean;
	activeTurnId: string | null;
	effectiveActiveId: string | null;
	windowed: TurnWindow;
	hoveredTurnId: string | null;
	scrollToBottom: () => void;
	scrollToTurn: (turnId: string) => void;
	hoverTurn: (turnId: string) => void;
	endHoverTurn: (turnId: string) => void;
}

/**
 * `hold` freezes the follow-the-tail behaviour — a reader who unfolded the older half of
 * the conversation is auditing, and re-pinning them to the bottom would undo the click.
 * `waiting` is a row that appears under the last turn without changing it, so the re-pin
 * has to be told about it or the row that says "a turn is starting" starts off-screen.
 */
export function useTurnList(
	turns: Turn[],
	running: boolean,
	sessionFile: string | null,
	waiting = false,
): TurnListState {
	const scrollVpRef = useRef<HTMLDivElement | null>(null);
	const turnRefs = useRef<Map<string, HTMLElement>>(new Map());
	const pinnedToBottomRef = useRef(true);
	const [showJumpBottom, setShowJumpBottom] = useState(false);
	const [activeTurnId, setActiveTurnId] = useState<string | null>(null);
	const [hoveredTurnId, setHoveredTurnId] = useState<string | null>(null);
	const [now, setNow] = useState(() => Date.now());
	const programmaticBottomRef = useRef(false);
	const tailSignature = tailStreamSignature(turns.at(-1));

	useEffect(() => {
		if (!running) return;
		const timer = window.setInterval(() => setNow(Date.now()), 250);
		return () => window.clearInterval(timer);
	}, [running]);

	// biome-ignore lint/correctness/useExhaustiveDependencies: sessionFile resets scroll on session switch
	useEffect(() => {
		pinnedToBottomRef.current = true;
		programmaticBottomRef.current = false;
		setShowJumpBottom(false);
		setHoveredTurnId(null);
		setActiveTurnId(null);
		const element = scrollVpRef.current;
		if (element) element.scrollTop = element.scrollHeight;
	}, [sessionFile]);

	const scrollToBottom = useCallback(() => {
		const element = scrollVpRef.current;
		if (!element) return;
		programmaticBottomRef.current = true;
		element.scrollTo({ top: element.scrollHeight, behavior: scrollBehavior() });
		pinnedToBottomRef.current = true;
		setShowJumpBottom(false);
		const latest = turns.at(-1);
		if (latest) setActiveTurnId(latest.id);
	}, [turns]);

	const scrollToTurn = useCallback((turnId: string) => {
		const target = turnRefs.current.get(turnId);
		const element = scrollVpRef.current;
		if (!target || !element) return;
		programmaticBottomRef.current = false;
		pinnedToBottomRef.current = false;
		setShowJumpBottom(true);
		setActiveTurnId(turnId);
		const top = element.scrollTop + target.getBoundingClientRect().top - element.getBoundingClientRect().top;
		element.scrollTo({ top, behavior: scrollBehavior() });
	}, []);

	/** Hovering a dot names that turn; leaving it clears only if it is still the hovered one. */
	const hoverTurn = useCallback((turnId: string) => setHoveredTurnId(turnId), []);
	const endHoverTurn = useCallback(
		(turnId: string) => setHoveredTurnId((previous) => (previous === turnId ? null : previous)),
		[],
	);

	useEffect(() => {
		const element = scrollVpRef.current;
		if (!element || turns.length === 0) return;
		const onScroll = () => {
			const distance = element.scrollHeight - element.scrollTop - element.clientHeight;
			const pinned = distance < 72 || programmaticBottomRef.current;
			if (distance < 72) programmaticBottomRef.current = false;
			pinnedToBottomRef.current = pinned;
			setShowJumpBottom(!pinned);

			if (pinned) {
				const latest = turns.at(-1);
				if (latest) setActiveTurnId((previous) => (previous === latest.id ? previous : latest.id));
				return;
			}

			const viewportTop = element.getBoundingClientRect().top;
			let bestId = turns[0]?.id ?? null;
			let bestDistance = Number.POSITIVE_INFINITY;
			for (const turn of turns) {
				const node = turnRefs.current.get(turn.id);
				if (!node) continue;
				const delta = Math.abs(node.getBoundingClientRect().top - (viewportTop + 28));
				if (delta < bestDistance) {
					bestDistance = delta;
					bestId = turn.id;
				}
			}
			if (bestId) setActiveTurnId((previous) => (previous === bestId ? previous : bestId));
		};
		element.addEventListener("scroll", onScroll, { passive: true });
		return () => element.removeEventListener("scroll", onScroll);
	}, [turns]);

	useLayoutEffect(() => {
		const element = scrollVpRef.current;
		if (element && pinnedToBottomRef.current) {
			element.scrollTop = element.scrollHeight;
			const latest = turns.at(-1);
			if (latest) setActiveTurnId(latest.id);
		}
	}, [tailSignature, turns, waiting]);

	const windowed = useMemo(() => nodeWindow(turns, activeTurnId), [activeTurnId, turns]);

	return {
		scrollVpRef,
		turnRefs,
		now,
		showJumpBottom,
		activeTurnId,
		effectiveActiveId: activeTurnId ?? turns.at(-1)?.id ?? null,
		windowed,
		hoveredTurnId,
		scrollToBottom,
		scrollToTurn,
		hoverTurn,
		endHoverTurn,
	};
}
