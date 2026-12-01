/**
 * The transcript: the numbered turns of the session, and the controls over how they read.
 *
 * This module is the composition point. It indexes turns, scopes the actions a turn can ask
 * for, and draws the list; where the view sits while the list grows is `useTurnList.ts`, the
 * row model is `rows.ts`, the row renderers are `EntryRow.tsx`, and the turn itself is
 * `TurnBlock.tsx`.
 */

import { useCallback, useMemo, useState } from "react";
import type { Turn } from "../../api/types.ts";
import {
	BlueprintConfirmModal,
	EngineeringScrollbar,
	HingeDropdown,
	type HingeOption,
	useLeadTip,
} from "../../primitives/index.ts";
import type { ThinkingDisplayMode } from "../../state/console-store.tsx";
import { useConsole } from "../../state/console-store.tsx";
import { DiffModal } from "./DiffModal.tsx";
import { EmptyTranscript } from "./EmptyTranscript.tsx";
import { EngineeringComposer } from "./EngineeringComposer.tsx";
import { FoldedTurns } from "./FoldedTurns.tsx";
import styles from "./InferenceStream.module.css";
import { PendingTurn } from "./PendingTurn.tsx";
import { awaitingNextTurn, foldsDelivery, foldTurns, nextTurnNumber, TURN_KEEP } from "./turnFacts.ts";
import { TurnBlock } from "./TurnBlock.tsx";
import { TurnRail } from "./TurnRail.tsx";
import { useTurnList } from "./useTurnList.ts";

// The row model and its folding rules are this module's contract: the step-cluster and
// compaction-seam tests read them from here, not from where they moved to.
export { CLUSTER_KEEP, CLUSTER_MIN, clusterRows, clusterSummary, toRows } from "./rows.ts";
export type { CompactionEntry, Row, StepCounts } from "./rows.ts";
export { isSeamOnlyTurn, TURN_KEEP } from "./turnFacts.ts";

const THINKING_MODES: HingeOption<ThinkingDisplayMode>[] = [
	{ value: "collapsed", label: "折叠" },
	{ value: "expanded", label: "展开" },
	{ value: "hidden", label: "隐藏" },
];

export function InferenceStream() {
	const { state, setThinkingDisplay, forkAt, resend, revert, loadOlder } = useConsole();
	const viewTip = useLeadTip("思考过程怎么显示");
	// An empty session paints the canvas instead of a turn list, so the painted session's
	// turns are only shown when there is at least one.
	const turns = state.turns;
	/** The older turns are behind a card until someone opens it; the newest few stay as they are. */
	const [foldOpen, setFoldOpen] = useState(false);
	const fold = useMemo(() => foldTurns(turns, TURN_KEEP, foldOpen), [turns, foldOpen]);
	/** No turn block exists yet, so the list itself has to say that a turn is starting. */
	const waiting = awaitingNextTurn({
		pending: state.pending,
		running: state.running,
		activeTurnId: state.activeTurnId,
	});
	const {
		scrollVpRef,
		turnRefs,
		now,
		showJumpBottom,
		effectiveActiveId,
		windowed,
		hoveredTurnId,
		scrollToBottom,
		scrollToTurn,
		hoverTurn,
		endHoverTurn,
	} = useTurnList(fold.shown, state.running, state.session?.sessionFile ?? null, foldOpen, waiting);

	/** The turn being read or watched: the only one drawn with its work in the open. */
	const newestTurnId = turns.at(-1)?.id ?? null;

	/** The folded turns, as the rail's one range node: a fold must not make them uncountable. */
	const foldedRange = useMemo(() => {
		const first = fold.folded[0];
		const last = fold.folded.at(-1);
		if (first === undefined || last === undefined) return null;
		return { from: first.index, to: last.index, count: fold.folded.length, open: foldOpen };
	}, [fold.folded, foldOpen]);

	/** Opening holds the view where the card is; closing goes back to the newest turn. */
	const toggleFold = useCallback(() => {
		const next = !foldOpen;
		setFoldOpen(next);
		if (!next) scrollToBottom();
	}, [foldOpen, scrollToBottom]);
	/** 再问一次 appends the same question to the same conversation, so it asks first. */
	const [resendTarget, setResendTarget] = useState<string | null>(null);
	/** 编辑重发 forks the conversation, so it names the turn it cuts at before doing it. */
	const [forkTarget, setForkTarget] = useState<Turn | null>(null);
	const [diffPath, setDiffPath] = useState<string | null>(null);
	const [revertTarget, setRevertTarget] = useState<string | null>(null);

	/** A fork is a new conversation: the console names the turn it cuts at before it cuts. */
	const askFork = useCallback((turn: Turn) => setForkTarget(turn), []);

	const resendPrompt = useCallback((text: string) => setResendTarget(text), []);

	const showDiff = useCallback((path: string) => setDiffPath(path), []);
	const askRevert = useCallback((path: string) => setRevertTarget(path), []);

	/** The error card's "换个模型重试" opens the picker the composer owns. */
	const openModelPicker = useCallback(() => {
		document.getElementById("litepi-model-trigger")?.click();
	}, []);

	const title = state.session?.sessionName ?? (turns.length > 0 ? "当前会话" : "新会话");

	return (
		<main className={styles.container}>
			<div className={styles.streamArea}>
				{state.stopFeedback === null ? null : (
					<div className={styles.stopBar} role="status">
						<span className={styles.stopTag}>STOPPED</span>
						<span className={styles.stopText}>{state.stopFeedback}</span>
					</div>
				)}
				{/* The transcript below is already the session that was clicked; this line says
				    which half of the click is still running behind it. */}
				{state.opening === null ? null : (
					<div className={styles.openBar} role="status">
						<span className={`${styles.openRing} anim-spin-slow`} aria-hidden="true" />
						<span className={styles.openText}>
							正在启动 pi
							<span className={styles.openAside}>下面的记录来自磁盘，启动完就能继续</span>
						</span>
					</div>
				)}
				{turns.length > 0 ? (
					<div className={styles.viewBar}>
						<span className={styles.viewLabel} {...viewTip}>
							思考
						</span>
						<HingeDropdown
							value={state.thinkingDisplay}
							options={THINKING_MODES}
							onChange={setThinkingDisplay}
							align="right"
							tipLabel="思考过程怎么显示"
						/>
					</div>
				) : null}
				{turns.length === 0 ? (
					<EmptyTranscript />
				) : (
					<div className={styles.scrollHost}>
						<EngineeringScrollbar viewportRef={scrollVpRef}>
							<div className={styles.turnList}>
								{/* Older turns are read from the session file, so this works with no process. */}
								{state.hasMore ? (
									<button
										type="button"
										className={`${styles.loadOlder} ${fold.folded.length > 0 ? styles.loadOlderQuiet : ""}`}
										disabled={state.loadingOlder}
										onClick={() => void loadOlder()}
									>
										{state.loadingOlder ? "载入中…" : "载入更早的回合"}
									</button>
								) : state.oldestOffset > 0 ? (
									<span className={styles.loadOlderDone}>没有更早的回合了</span>
								) : null}
								{fold.folded.length === 0 ? null : (
									<FoldedTurns
										turns={fold.folded}
										open={foldOpen}
										onToggle={toggleFold}
									/>
								)}
								{fold.shown.map((turn) => (
									<div
										key={turn.id}
										ref={(element) => {
											if (element) turnRefs.current.set(turn.id, element);
											else turnRefs.current.delete(turn.id);
										}}
									>
										<TurnBlock
											turn={turn}
											deliveryOnly={foldsDelivery(turn, newestTurnId)}
											now={now}
											running={state.running}
											onFork={askFork}
											onResend={resendPrompt}
											onSwitchModel={openModelPicker}
											onShowDiff={showDiff}
											onRevert={askRevert}
										/>
									</div>
								))}
								{waiting ? <PendingTurn index={nextTurnNumber(turns)} /> : null}
							</div>
						</EngineeringScrollbar>

						<TurnRail
							windowed={windowed}
							folded={foldedRange}
							onFold={toggleFold}
							activeId={effectiveActiveId}
							hoveredId={hoveredTurnId}
							now={now}
							onSelect={scrollToTurn}
							onHover={hoverTurn}
							onHoverEnd={endHoverTurn}
						/>

						{showJumpBottom ? (
							<button type="button" className={styles.jumpBottomBtn} onClick={scrollToBottom}>
								↓ 跟随最新输出
							</button>
						) : null}
					</div>
				)}
			</div>

			<EngineeringComposer />

			{/* 再问一次 and the error card's 重试 do the same thing: append the same question. */}
			<BlueprintConfirmModal
				open={resendTarget !== null}
				title="再问一次"
				message={`会在对话末尾追加同一条问题，旧回答仍在上下文里，${title} 会多一轮。`}
				targetDetail={resendTarget === null ? undefined : resendTarget.slice(0, 160)}
				confirmLabel="再问一次"
				onCancel={() => setResendTarget(null)}
				onConfirm={() => {
					const text = resendTarget;
					setResendTarget(null);
					if (text !== null) void resend(text);
				}}
			/>

			{/* 编辑重发 is a real fork (#10), so the console says what it cuts before it cuts. */}
			<BlueprintConfirmModal
				open={forkTarget !== null}
				title="从这一轮分叉"
				message="新会话会保留到这一轮之前的历史，本轮提问回到输入框等你改写。原会话完整保留并标记为 (已分叉)，两边可以分别继续。"
				targetDetail={forkTarget?.userPrompt.slice(0, 160)}
				confirmLabel="分叉"
				onCancel={() => setForkTarget(null)}
				onConfirm={() => {
					const turn = forkTarget;
					setForkTarget(null);
					if (turn !== null) void forkAt(turn).catch(() => undefined);
				}}
			/>

			<BlueprintConfirmModal
				open={revertTarget !== null}
				title="还原文件确认"
				message="按 git 工作区（没有 git 时按回合开始时的快照）把这个文件写回改动之前。本轮的其它文件不受影响，这个操作不可撤销。"
				targetDetail={revertTarget ?? undefined}
				confirmLabel="还原"
				onCancel={() => setRevertTarget(null)}
				onConfirm={() => {
					const path = revertTarget;
					setRevertTarget(null);
					if (path !== null) void revert([path]);
				}}
			/>

			<DiffModal path={diffPath} onClose={() => setDiffPath(null)} />
		</main>
	);
}
