/**
 * The rail down the side of the transcript: one dot per turn, the active one marked, and a
 * hover card naming what that turn did.
 *
 * Two hundred turns is more than a rail can hold, so it only shows the window around the
 * active turn — but it shows the numbers, so the turns outside it are still countable.
 */

import type { Turn } from "../../../api/types.ts";
import { formatTurnElapsed, summarizeTurn, type TurnWindow } from "./turnFacts.ts";
import styles from "./TurnRail.module.css";

export interface TurnRailProps {
	windowed: TurnWindow;
	activeId: string | null;
	hoveredId: string | null;
	now: number;
	onSelect: (turnId: string) => void;
	onHover: (turnId: string) => void;
	onHoverEnd: (turnId: string) => void;
}

export function TurnRail({
	windowed,
	activeId,
	hoveredId,
	now,
	onSelect,
	onHover,
	onHoverEnd,
}: TurnRailProps) {
	if (windowed.turns.length === 0) return null;

	return (
		<nav className={styles.nodeRail} aria-label="对话轮次节点导航">
			{windowed.hiddenBefore > 0 || windowed.hiddenAfter > 0 ? (
				<span className={styles.nodeRailRange}>
					第 {windowed.turns[0]?.index}–{windowed.turns.at(-1)?.index} 轮
				</span>
			) : null}
			{windowed.turns.map((turn) => (
				<TurnNode
					key={turn.id}
					turn={turn}
					active={activeId === turn.id}
					hovered={hoveredId === turn.id}
					now={now}
					onSelect={onSelect}
					onHover={onHover}
					onHoverEnd={onHoverEnd}
				/>
			))}
		</nav>
	);
}

interface TurnNodeProps {
	turn: Turn;
	active: boolean;
	hovered: boolean;
	now: number;
	onSelect: (turnId: string) => void;
	onHover: (turnId: string) => void;
	onHoverEnd: (turnId: string) => void;
}

/** 推理中 / 异常 / how long it took: what the dot's card says after the number. */
function nodeStatus(turn: Turn, elapsed: string): string {
	if (turn.status === "streaming") return "推理中";
	if (turn.status === "error") return "异常";
	return elapsed || "完成";
}

/** One dot, and the card that names the turn it stands for while it is hovered. */
function TurnNode({ turn, active, hovered, now, onSelect, onHover, onHoverEnd }: TurnNodeProps) {
	const statusLabel = nodeStatus(turn, formatTurnElapsed(turn, now));
	const tools = turn.entries.filter((entry) => entry.kind === "tool").length;

	return (
		<button
			type="button"
			className={styles.nodeItem}
			data-active={active ? "true" : "false"}
			data-status={turn.status}
			aria-label={`跳转到第 ${turn.index} 轮对话`}
			onClick={() => onSelect(turn.id)}
			onMouseEnter={() => onHover(turn.id)}
			onMouseLeave={() => onHoverEnd(turn.id)}
			onFocus={() => onHover(turn.id)}
			onBlur={() => onHoverEnd(turn.id)}
		>
			<span className={`${styles.nodeDot}${turn.status === "streaming" ? " anim-pulse" : ""}`} />
			{hovered ? (
				<span className={styles.nodeTooltip} role="tooltip">
					<span className={styles.nodeTooltipHead}>
						<span className={styles.nodeTooltipTitle}>第 {turn.index} 轮</span>
						<span>· {statusLabel}</span>
						{tools > 0 ? <span>· {tools} 工具</span> : null}
					</span>
					<span className={styles.nodeTooltipSnippet}>{summarizeTurn(turn)}</span>
				</span>
			) : null}
		</button>
	);
}
