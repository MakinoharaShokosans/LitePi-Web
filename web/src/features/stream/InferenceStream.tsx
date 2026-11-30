import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { TimelineEntry, ToolCallView, Turn } from "../../api/types.ts";
import type { ThinkingDisplayMode } from "../../state/console-store.tsx";
import {
	BlueprintConfirmModal,
	EngineeringScrollbar,
	HingeDropdown,
	type HingeOption,
	SvgIcon,
	useLeadTip,
} from "../../primitives/index.ts";
import { useConsole } from "../../state/console-store.tsx";
import { isReadOnlyTool } from "../../state/tool-view.ts";
import { DiffModal } from "./DiffModal.tsx";
import { EmptyTranscript } from "./EmptyTranscript.tsx";
import { EngineeringComposer } from "./EngineeringComposer.tsx";
import { ErrorCard } from "./ErrorCard.tsx";
import styles from "./InferenceStream.module.css";
import { Markdown } from "./Markdown.tsx";
import { ToolCallCard } from "./ToolCallCard.tsx";
import { ToolGroup } from "./ToolGroup.tsx";
import { TurnActions } from "./TurnActions.tsx";

const MAX_TURN_NODES = 24;

function formatTurnElapsed(turn: Turn, now: number): string {
	const elapsed = turn.status === "streaming" ? now - turn.startedAt : turn.elapsedMs;
	if (elapsed <= 0) return "";
	return elapsed >= 1000 ? `${(elapsed / 1000).toFixed(1)}s` : `${elapsed}ms`;
}

function ThinkingBlock({ text, streaming }: { text: string; streaming?: boolean }) {
	const { state } = useConsole();
	const [manualExpanded, setManualExpanded] = useState<boolean | null>(null);
	const defaultExpanded = state.thinkingDisplay === "expanded" || Boolean(streaming);
	const expanded = manualExpanded ?? defaultExpanded;
	const tailRef = useRef<HTMLDivElement | null>(null);

	useEffect(() => {
		if (streaming && tailRef.current) {
			tailRef.current.scrollTop = tailRef.current.scrollHeight;
		}
	}, [streaming, text]);

	if (!text.trim()) return null;
	if (state.thinkingDisplay === "hidden" && !streaming) return null;

	return (
		<div className={styles.thinkingBlock}>
			<button
				type="button"
				className={styles.thinkingToggle}
				onClick={() => setManualExpanded(!(manualExpanded ?? Boolean(streaming)))}
				aria-expanded={expanded}
			>
				<span className={styles.thinkingTitle}>
					<span className={streaming ? styles.thinkingPulse : styles.thinkingGlyph}>{streaming ? "◐" : "▸"}</span>
					<span>{streaming ? "正在思考..." : "思考过程"}</span>
					<span className={styles.thinkingMeta}>· {text.length} 字</span>
				</span>
				<SvgIcon name="chevron" size={11} rotated={expanded} />
			</button>
			{expanded ? (
				<div ref={tailRef} className={styles.thinkingBody}>
					{text}
				</div>
			) : null}
		</div>
	);
}

/**
 * A compaction seam, or a run of them. pi replaces earlier turns with a summary; without
 * this line the conversation silently starts forgetting things it was told.
 *
 * Consecutive folds are one seam, not one per fold. A page painted from its newest messages
 * carries every fold of the session, and six rows of "以上对话已压缩为摘要" with their own
 * margins turned into half a screen of empty paper saying the same thing six times. One line
 * with a count says it once; the summaries are all still one click away.
 */
function CompactionSeam({ entries }: { entries: Extract<TimelineEntry, { kind: "compaction" }>[] }) {
	const [open, setOpen] = useState(false);
	const only = entries.length === 1 ? entries[0] : undefined;
	const range =
		only?.tokensBefore !== undefined && only.tokensAfter !== undefined
			? ` · ${only.tokensBefore} → ${only.tokensAfter} tokens`
			: "";
	const summarised = entries.some((entry) => entry.summary !== undefined);

	return (
		<div className={styles.compactionRow}>
			<button
				type="button"
				className={styles.compactionToggle}
				onClick={() => setOpen((value) => !value)}
				disabled={!summarised}
				aria-expanded={open}
			>
				<span className={styles.compactionRule} aria-hidden="true" />
				<span className={styles.compactionText}>
					以上对话已压缩为摘要{entries.length > 1 ? ` ×${entries.length}` : range}
					{summarised ? (open ? "（点击收起）" : "（点击查看）") : ""}
				</span>
				<span className={styles.compactionRule} aria-hidden="true" />
			</button>
			{open ? (
				<div className={styles.compactionSummaries}>
					{entries.map((entry, index) =>
						entry.summary === undefined ? null : (
							<div key={entry.id} className={styles.compactionSummary}>
								{entries.length > 1 ? (
									<span className={styles.compactionIndex}>
										第 {index + 1} 次
										{entry.tokensBefore !== undefined ? ` · ${entry.tokensBefore} tokens` : ""}
									</span>
								) : null}
								<Markdown text={entry.summary} />
							</div>
						),
					)}
				</div>
			) : null}
		</div>
	);
}

/** One row of the transcript: a folded run of reads, a run of seams, a step cluster, or an entry. */
export type Row =
	| { key: string; kind: "reads"; tools: ToolCallView[] }
	| { key: string; kind: "seams"; entries: Extract<TimelineEntry, { kind: "compaction" }>[] }
	| { key: string; kind: "cluster"; rows: Row[]; counts: StepCounts; hidden: number }
	| { key: string; kind: "entry"; entry: TimelineEntry };

/** What a run of work is made of, counted for the one line that stands in for it. */
export interface StepCounts {
	thinking: number;
	run: number;
	edit: number;
	read: number;
	other: number;
	failed: number;
}

/** A compaction entry, narrowed: the seam renderer reads a summary and a token count. */
type CompactionEntry = Extract<TimelineEntry, { kind: "compaction" }>;

/**
 * How many of a run's newest steps stay on screen, and how short a run has to be before
 * folding it costs more than it saves.
 */
export const CLUSTER_KEEP = 5;
export const CLUSTER_MIN = CLUSTER_KEEP + 2;

/** The bucket a tool call is counted in on the cluster's line. */
function toolBucket(name: string): "run" | "edit" | "read" | "other" {
	if (name === "bash") return "run";
	if (name === "edit" || name === "write") return "edit";
	if (isReadOnlyTool(name)) return "read";
	return "other";
}

/** Whether a row is *work* — the part of a long turn you watch rather than read. */
function isStep(row: Row): boolean {
	if (row.kind === "reads") return true;
	if (row.kind !== "entry") return false;
	return row.entry.kind === "thinking" || row.entry.kind === "tool" || row.entry.kind === "bash";
}

/** Adds one row's steps to the running count. */
function addSteps(counts: StepCounts, row: Row): void {
	if (row.kind === "reads") {
		counts.read += row.tools.length;
		counts.failed += row.tools.filter((tool) => tool.status === "error").length;
		return;
	}
	if (row.kind !== "entry") return;
	const entry = row.entry;
	if (entry.kind === "thinking") {
		counts.thinking += 1;
		return;
	}
	if (entry.kind === "bash") {
		counts.run += 1;
		if (entry.exitCode !== undefined && entry.exitCode !== 0) counts.failed += 1;
		return;
	}
	if (entry.kind === "tool") {
		counts[toolBucket(entry.tool.name)] += 1;
		if (entry.tool.status === "error") counts.failed += 1;
	}
}

function countSteps(rows: Row[]): StepCounts {
	const counts: StepCounts = { thinking: 0, run: 0, edit: 0, read: 0, other: 0, failed: 0 };
	for (const row of rows) addSteps(counts, row);
	return counts;
}

/**
 * The cluster's one line: what the folded work consisted of.
 *
 * Counted by verb rather than as a total, because "118 steps" says how busy it was and
 * "思考 41 · 执行 18 · 编辑 9" says what it was doing.
 */
export function clusterSummary(counts: StepCounts): string {
	const parts: string[] = [];
	if (counts.thinking > 0) parts.push(`思考 ${counts.thinking}`);
	if (counts.run > 0) parts.push(`执行 ${counts.run}`);
	if (counts.edit > 0) parts.push(`编辑 ${counts.edit}`);
	if (counts.read > 0) parts.push(`读取 ${counts.read}`);
	if (counts.other > 0) parts.push(`工具 ${counts.other}`);
	return parts.join(" · ");
}

/**
 * Folds the middle of a long run of work into one line, keeping the newest `CLUSTER_KEEP`.
 *
 * A turn that thinks and runs bash for ten minutes produces a screen of cards and a
 * paragraph of prose, and the cards are the part you scroll past. The newest steps stay —
 * those are what the run is doing right now — and everything behind them becomes one line
 * that says what it consisted of and opens on a click. Text, errors, notices and seams
 * never fold: those are the results, and a result is never in the way.
 */
export function clusterRows(rows: Row[]): Row[] {
	const clustered: Row[] = [];
	let run: Row[] = [];

	const flush = () => {
		if (run.length === 0) return;
		// Measured in rows, not in steps: a folded run of twelve reads is already one line,
		// and folding one line saves nothing.
		if (run.length <= CLUSTER_MIN) {
			clustered.push(...run);
			run = [];
			return;
		}
		clustered.push({
			key: `cluster_${run[0]?.key ?? clustered.length}`,
			kind: "cluster",
			rows: run,
			counts: countSteps(run),
			hidden: run.length - CLUSTER_KEEP,
		});
		run = [];
	};

	for (const row of rows) {
		if (isStep(row)) {
			run.push(row);
			continue;
		}
		flush();
		clustered.push(row);
	}
	flush();
	return clustered;
}

/**
 * Groups consecutive read-only calls so ten reads take one line, then folds the middle of
 * a long run of work. Any other entry (text, notice, seam) breaks the run.
 */
export function toRows(entries: TimelineEntry[]): Row[] {
	const rows: Row[] = [];
	let reads: ToolCallView[] = [];
	let seams: CompactionEntry[] = [];

	const flushSeams = () => {
		if (seams.length === 0) return;
		rows.push({ key: `seams_${seams[0]?.id ?? rows.length}`, kind: "seams", entries: seams });
		seams = [];
	};

	const flush = () => {
		if (reads.length === 0) return;
		if (reads.length === 1) {
			const only = reads[0];
			if (only !== undefined) {
				rows.push({ key: `tool_${only.id}`, kind: "entry", entry: { id: only.id, kind: "tool", tool: only } });
			}
		} else {
			const first = reads[0];
			rows.push({ key: `reads_${first?.id ?? rows.length}`, kind: "reads", tools: reads });
		}
		reads = [];
	};

	for (const entry of entries) {
		if (entry.kind === "tool" && isReadOnlyTool(entry.tool.name)) {
			flushSeams();
			reads.push(entry.tool);
			continue;
		}
		if (entry.kind === "compaction") {
			flush();
			seams.push(entry);
			continue;
		}
		flushSeams();
		flush();
		rows.push({ key: entry.id, kind: "entry", entry });
	}
	flush();
	flushSeams();
	return clusterRows(rows);
}

/** What every row needs from the turn that owns it. */
interface RowProps {
	streaming: boolean;
	aborted: boolean;
	onRetry: () => void;
	onSwitchModel: () => void;
}

/**
 * The middle of a long run, folded into one line.
 *
 * Collapsed it reads `思考 41 · 执行 18 · 编辑 9 …… 展开 47 步` and the newest five steps
 * below it; expanded it shows all of them and stops folding — a reader who opened it is
 * auditing, and re-closing the block under them would be the opposite of help.
 */
function ClusterRow({ row, ...props }: RowProps & { row: Extract<Row, { kind: "cluster" }> }) {
	const [open, setOpen] = useState(false);
	const visible = open ? row.rows : row.rows.slice(-CLUSTER_KEEP);
	const summary = clusterSummary(row.counts);

	return (
		<div className={styles.cluster}>
			<button
				type="button"
				className={styles.clusterToggle}
				onClick={() => setOpen((value) => !value)}
				aria-expanded={open}
			>
				<span className={styles.clusterTick} aria-hidden="true" />
				<span className={styles.clusterText}>
					{open ? null : <span className={styles.clusterLead}>共 {row.rows.length} 步</span>}
					{summary}
					{row.counts.failed > 0 ? (
						<span className={styles.clusterFailed}>{row.counts.failed} 次失败</span>
					) : null}
				</span>
				<span className={styles.clusterMore}>{open ? "收起" : "展开"}</span>
			</button>
			{visible.map((child) => (
				<EntryRow key={child.key} row={child} {...props} />
			))}
		</div>
	);
}

function EntryRow({ row, ...props }: RowProps & { row: Row }) {
	const { streaming, aborted, onRetry, onSwitchModel } = props;
	if (row.kind === "reads") return <ToolGroup tools={row.tools} aborted={aborted} />;
	if (row.kind === "seams") return <CompactionSeam entries={row.entries} />;
	if (row.kind === "cluster") return <ClusterRow row={row} {...props} />;

	const entry = row.entry;
	switch (entry.kind) {
		case "thinking":
			return (
				<ThinkingBlock text={entry.text} {...(entry.streaming !== undefined ? { streaming: entry.streaming } : {})} />
			);
		case "markdown":
			return <Markdown text={entry.text} streaming={streaming} />;
		case "tool":
			return <ToolCallCard tool={entry.tool} aborted={aborted} />;
		case "bash":
			return (
				<div className={styles.bashRow}>
					<div className={styles.bashHeader}>
						<span className="mono">$ {entry.command}</span>
						{entry.cancelled ? <span className={styles.bashCancelled}>已中止</span> : null}
						{entry.exitCode !== undefined ? (
							<span className={styles.bashExit} data-error={entry.exitCode !== 0 ? "true" : "false"}>
								exit {entry.exitCode}
							</span>
						) : null}
					</div>
					{entry.output ? <pre className={styles.bashOutput}>{entry.output}</pre> : null}
				</div>
			);
		case "compaction":
			// Reached only if a seam arrives outside a run; the grouper owns the common path.
			return <CompactionSeam entries={[entry]} />;
		case "notice":
			return (
				<div className={styles.noticeRow} data-level={entry.level}>
					<span>{entry.text}</span>
				</div>
			);
		case "error":
			return (
				// A compaction failure has nothing to resend or re-model: the actions would lie.
				<ErrorCard
					error={entry.error}
					{...(entry.error.kind === "request" ? { onRetry, onSwitchModel } : {})}
				/>
			);
		default:
			return null;
	}
}

/**
 * A turn that exists only to hold compaction seams.
 *
 * When every message the console has was written after the last fold, there is no turn to
 * hang the seam on, so the reducer makes one with no prompt. Painting it as `#1 · 完成` with
 * a copy-answer row claims a turn happened where the conversation only recorded that the
 * earlier part was folded away.
 */
export function isSeamOnlyTurn(turn: Turn): boolean {
	return turn.userPrompt.trim() === "" && turn.entries.every((entry) => entry.kind === "compaction");
}

/** Changes whenever the active turn grows, which is when the view should re-pin. */
function tailStreamSignature(turn: Turn | undefined): string {
	if (!turn) return "";
	const tail = turn.entries.at(-1);
	const size =
		tail === undefined
			? 0
			: tail.kind === "markdown" || tail.kind === "thinking"
				? tail.text.length
				: tail.kind === "tool"
					? tail.tool.output.length + (tail.tool.argumentBytes ?? 0)
					: 0;
	return `${turn.id}:${turn.entries.length}:${size}`;
}

function summarizeTurn(turn: Turn): string {
	const tools = turn.entries.filter((entry) => entry.kind === "tool").length;
	const text = turn.entries.findLast((entry) => entry.kind === "markdown");
	if (text?.kind === "markdown") return text.text.slice(0, 120);
	if (tools > 0) return `${tools} 个工具调用`;
	return turn.userPrompt.slice(0, 120);
}

function nodeWindow(turns: Turn[], activeId: string | null): { turns: Turn[]; hiddenBefore: number; hiddenAfter: number } {
	if (turns.length <= MAX_TURN_NODES) return { turns, hiddenBefore: 0, hiddenAfter: 0 };
	const activeIndex = turns.findIndex((turn) => turn.id === activeId);
	const center = activeIndex === -1 ? turns.length - 1 : activeIndex;
	const half = Math.floor(MAX_TURN_NODES / 2);
	const start = Math.max(0, Math.min(turns.length - MAX_TURN_NODES, center - half));
	return {
		turns: turns.slice(start, start + MAX_TURN_NODES),
		hiddenBefore: start,
		hiddenAfter: start + MAX_TURN_NODES < turns.length ? turns.length - start - MAX_TURN_NODES : 0,
	};
}

const THINKING_MODES: HingeOption<ThinkingDisplayMode>[] = [
	{ value: "collapsed", label: "折叠" },
	{ value: "expanded", label: "展开" },
	{ value: "hidden", label: "隐藏" },
];

export interface TurnBlockProps {
	turn: Turn;
	now: number;
	running: boolean;
	onFork: (turn: Turn) => void;
	onResend: (text: string) => void;
	onSwitchModel: () => void;
	onShowDiff: (path: string) => void;
	onRevert: (path: string) => void;
}

/**
 * One numbered turn. Memoized on the turn object: the reducer replaces only the turn that
 * changed, so streaming into the last one leaves the fifty above it untouched.
 */
const TurnBlock = memo(
	function TurnBlock({
		turn,
		now,
		running,
		onFork,
		onResend,
		onSwitchModel,
		onShowDiff,
		onRevert,
	}: TurnBlockProps) {
		const streaming = turn.status === "streaming";
		const rows = useMemo(() => toRows(turn.entries), [turn.entries]);
		const elapsedLabel = formatTurnElapsed(turn, now);
		const statusLabel = streaming ? "推理中" : turn.status === "error" ? "异常" : "完成";
		const retry = useCallback(() => onResend(turn.userPrompt), [onResend, turn.userPrompt]);
		const seamOnly = isSeamOnlyTurn(turn);

		return (
			<section className={styles.turnBlock} data-seam={seamOnly ? "true" : undefined}>
				{turn.userPrompt.trim() ? (
					<div className={styles.userPromptRow}>
						<div className={styles.userPromptBox}>{turn.userPrompt}</div>
					</div>
				) : null}

				{seamOnly ? null : (
					<div className={styles.turnHeader}>
						<span>
							#{turn.index} · {statusLabel}
							{turn.model ? ` · ${turn.model}` : ""}
							{turn.aborted ? " · 已手动中止" : ""}
						</span>
						{elapsedLabel ? <span className="tabular">{elapsedLabel}</span> : null}
					</div>
				)}

				{rows.map((row) => (
					<EntryRow
						key={row.key}
						row={row}
						streaming={streaming}
						aborted={turn.aborted === true}
						onRetry={retry}
						onSwitchModel={onSwitchModel}
					/>
				))}

				{streaming ? (
					<div className={styles.streamingLoader}>
						<span className={styles.loaderRing} aria-hidden="true" />
						<span>{running ? "推理执行中..." : "收尾中..."}</span>
					</div>
				) : null}

				{seamOnly ? null : (
					<TurnActions
						turn={turn}
						onFork={() => onFork(turn)}
						onResend={() => onResend(turn.userPrompt)}
						onViewDiff={onShowDiff}
						onRevert={onRevert}
					/>
				)}
			</section>
		);
	},
	(previous, next) =>
		previous.turn === next.turn &&
		previous.running === next.running &&
		(previous.turn.status !== "streaming" || previous.now === next.now),
);

export function InferenceStream() {
	const { state, setThinkingDisplay, forkAt, resend, revert, loadOlder } = useConsole();
	const viewTip = useLeadTip("思考过程怎么显示");
	const scrollVpRef = useRef<HTMLDivElement | null>(null);
	const turnRefs = useRef<Map<string, HTMLElement>>(new Map());
	const pinnedToBottomRef = useRef(true);
	const [showJumpBottom, setShowJumpBottom] = useState(false);
	const [activeTurnId, setActiveTurnId] = useState<string | null>(null);
	const [hoveredTurnId, setHoveredTurnId] = useState<string | null>(null);
	const [now, setNow] = useState(() => Date.now());
	/** 再问一次 appends the same question to the same conversation, so it asks first. */
	const [resendTarget, setResendTarget] = useState<string | null>(null);
	/** 编辑重发 forks the conversation, so it names the turn it cuts at before doing it. */
	const [forkTarget, setForkTarget] = useState<Turn | null>(null);
	const [diffPath, setDiffPath] = useState<string | null>(null);
	const [revertTarget, setRevertTarget] = useState<string | null>(null);

	// An empty session paints the canvas instead of a turn list, so the painted session's
	// turns are only shown when there is at least one.
	const turns = state.turns;
	const sessionFile = state.session?.sessionFile ?? null;
	const lastTurn = turns.at(-1);
	const tailSignature = tailStreamSignature(lastTurn);

	useEffect(() => {
		if (!state.running) return;
		const timer = window.setInterval(() => setNow(Date.now()), 250);
		return () => window.clearInterval(timer);
	}, [state.running]);

	// biome-ignore lint/correctness/useExhaustiveDependencies: sessionFile resets scroll on session switch
	useEffect(() => {
		pinnedToBottomRef.current = true;
		setShowJumpBottom(false);
		setHoveredTurnId(null);
		setActiveTurnId(null);
		const element = scrollVpRef.current;
		if (element) element.scrollTop = element.scrollHeight;
	}, [sessionFile]);

	const scrollToBottom = useCallback(() => {
		const element = scrollVpRef.current;
		if (!element) return;
		element.scrollTop = element.scrollHeight;
		pinnedToBottomRef.current = true;
		setShowJumpBottom(false);
		const latest = turns.at(-1);
		if (latest) setActiveTurnId(latest.id);
	}, [turns]);

	const scrollToTurn = useCallback((turnId: string) => {
		const target = turnRefs.current.get(turnId);
		if (!target) return;
		pinnedToBottomRef.current = false;
		setShowJumpBottom(true);
		setActiveTurnId(turnId);
		target.scrollIntoView({ behavior: "smooth", block: "start" });
	}, []);

	useEffect(() => {
		const element = scrollVpRef.current;
		if (!element || turns.length === 0) return;
		const onScroll = () => {
			const distance = element.scrollHeight - element.scrollTop - element.clientHeight;
			const pinned = distance < 72;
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
	}, [tailSignature, turns]);

	const windowed = useMemo(() => nodeWindow(turns, activeTurnId), [activeTurnId, turns]);
	const effectiveActiveId = activeTurnId ?? turns.at(-1)?.id ?? null;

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
										className={styles.loadOlder}
										disabled={state.loadingOlder}
										onClick={() => void loadOlder()}
									>
										{state.loadingOlder ? "载入中…" : "载入更早的回合"}
									</button>
								) : state.oldestOffset > 0 ? (
									<span className={styles.loadOlderDone}>没有更早的回合了</span>
								) : null}
								{turns.map((turn) => (
									<div
										key={turn.id}
										ref={(element) => {
											if (element) turnRefs.current.set(turn.id, element);
											else turnRefs.current.delete(turn.id);
										}}
									>
										<TurnBlock
											turn={turn}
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
							</div>
						</EngineeringScrollbar>

						{windowed.turns.length > 0 ? (
							<nav className={styles.nodeRail} aria-label="对话轮次节点导航">
								{windowed.hiddenBefore > 0 || windowed.hiddenAfter > 0 ? (
									<span className={styles.nodeRailRange}>
										#{windowed.turns[0]?.index}-#{windowed.turns.at(-1)?.index}
									</span>
								) : null}
								{windowed.turns.map((turn) => {
									const isActive = effectiveActiveId === turn.id;
									const isHovered = hoveredTurnId === turn.id;
									const elapsed = formatTurnElapsed(turn, now);
									const statusLabel =
										turn.status === "streaming" ? "推理中" : turn.status === "error" ? "异常" : elapsed || "完成";
									const tools = turn.entries.filter((entry) => entry.kind === "tool").length;

									return (
										<button
											key={turn.id}
											type="button"
											className={styles.nodeItem}
											data-active={isActive ? "true" : "false"}
											data-status={turn.status}
											aria-label={`跳转到第 ${turn.index} 轮对话`}
											onClick={() => scrollToTurn(turn.id)}
											onMouseEnter={() => setHoveredTurnId(turn.id)}
											onMouseLeave={() => setHoveredTurnId((previous) => (previous === turn.id ? null : previous))}
											onFocus={() => setHoveredTurnId(turn.id)}
											onBlur={() => setHoveredTurnId((previous) => (previous === turn.id ? null : previous))}
										>
											<span className={styles.nodeDot} />
											{isHovered ? (
												<span className={styles.nodeTooltip} role="tooltip">
													<span className={styles.nodeTooltipHead}>
														<span className={styles.nodeTooltipTitle}>#{turn.index}</span>
														<span>· {statusLabel}</span>
														{tools > 0 ? <span>· {tools} 工具</span> : null}
													</span>
													<span className={styles.nodeTooltipSnippet}>{summarizeTurn(turn)}</span>
												</span>
											) : null}
										</button>
									);
								})}
							</nav>
						) : null}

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
