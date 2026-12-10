/**
 * The toolbar under the field: which model answers, how hard it thinks, how its thinking is
 * shown, the buttons that attach or insert something, and the send button.
 *
 * Model and reasoning strength sit together: pick a model, then how hard it thinks. Both are
 * properties of the running process, so a stopped session shows what the transcript recorded
 * instead of a menu that would spawn pi behind the click. The context menu is here too: it
 * starts the two tokens a draft can carry and hands image picking to the same input as the
 * attach button.
 */

import { useEffect, useRef, useState } from "react";
import type { ThinkingLevel } from "../../../api/types.ts";
import { HingeDropdown, type HingeOption, SvgIcon, useLeadTip } from "../../../primitives/index.ts";
import { type ConsoleState, type ThinkingDisplayMode, useConsole } from "../../../state/console-store.tsx";
import styles from "./EngineeringComposer.module.css";
import { ComposerSendButton } from "./ComposerInput.tsx";

/**
 * How a turn's reasoning is drawn. A reading preference, not a pi setting: it changes nothing
 * about the turn, only whether the 思考 blocks are folded, open, or left out.
 *
 * It sits in the toolbar rather than above the transcript, because a control that changes how
 * the next thing you read is drawn belongs with the field you type into, not on the shelf where
 * the answer is being read.
 */
const THINKING_DISPLAY_MODES: HingeOption<ThinkingDisplayMode>[] = [
	{ value: "collapsed", label: "思考折叠" },
	{ value: "expanded", label: "思考展开" },
	{ value: "hidden", label: "思考隐藏" },
];

const THINKING_LABELS: Record<ThinkingLevel, string> = {
	off: "OFF",
	minimal: "MIN",
	low: "LOW",
	medium: "MED",
	high: "HIGH",
	xhigh: "XHIGH",
	max: "MAX",
};

/** The one model picker in the console, found by id from the error card's "换个模型重试". */
export const MODEL_TRIGGER_ID = "litepi-model-trigger";

/**
 * Whether the model picker exists to be opened.
 *
 * Switching is a call into the session's pi process, so there must be one to call; and the
 * picker only draws when there is a model list to draw. The error card asks this before it
 * offers its "换个模型重试": with no picker on screen the button clicked a missing element
 * and did nothing at all.
 */
export function canSwitchModel(state: ConsoleState): boolean {
	return state.process === "running" && state.session?.model !== undefined && state.models.length > 0;
}

export interface ComposerControlsProps {
	/** Attached images light up the attach button. */
	hasImages: boolean;
	/** Images or inlined files: the send button lights up for either. */
	hasPayload: boolean;
	onSend: () => void;
	onAttachFiles: (files: File[]) => void;
	/** Appends `@` or `/` to the draft and gives the field back the focus. */
	onInsertToken: (token: string) => void;
}

export function ComposerControls({ hasImages, hasPayload, onSend, onAttachFiles, onInsertToken }: ComposerControlsProps) {
	const { state, setModel, setThinking, setThinkingDisplay, compact } = useConsole();
	const fileInput = useRef<HTMLInputElement | null>(null);
	const [contextOpen, setContextOpen] = useState(false);

	const attachTip = useLeadTip("附加图片（也可粘贴或拖入）");
	const contextTip = useLeadTip("添加上下文或快捷指令");
	const lockedThinkTip = useLeadTip("当前模型不支持切换推理强度");
	const lockedModelTip = useLeadTip(
		state.process === "running"
			? "这个 bridge 还没读到模型列表"
			: "会话进程未运行：点一下这个会话就会启动，模型菜单随即可用",
	);

	useEffect(() => {
		if (!contextOpen) return;
		const onPointerDown = (event: PointerEvent) => {
			const target = event.target as HTMLElement | null;
			if (target?.closest("[data-context-menu='true']") || target?.closest("[data-context-trigger='true']")) return;
			setContextOpen(false);
		};
		const onKeyDown = (event: globalThis.KeyboardEvent) => {
			if (event.key !== "Escape") return;
			// The console's Esc-to-abort checks for this: an open menu closes first.
			event.preventDefault();
			setContextOpen(false);
		};
		window.addEventListener("pointerdown", onPointerDown);
		window.addEventListener("keydown", onKeyDown);
		return () => {
			window.removeEventListener("pointerdown", onPointerDown);
			window.removeEventListener("keydown", onKeyDown);
		};
	}, [contextOpen]);

	const pickFiles = () => fileInput.current?.click();

	const modelOptions: HingeOption<string>[] = state.models.map((model) => ({
		value: `${model.provider}/${model.id}`,
		label: model.name,
		meta: model.provider,
	}));
	const activeModel = state.session?.model;
	const switchableModel = canSwitchModel(state);
	const thinkingOptions: HingeOption<ThinkingLevel>[] = state.thinkingLevels.map((level) => ({
		value: level,
		label: THINKING_LABELS[level],
	}));

	return (
		<div className={styles.toolbar}>
			<div className={styles.toolbarLeft}>
				{switchableModel ? (
					<HingeDropdown
						id={MODEL_TRIGGER_ID}
						value={`${activeModel?.provider}/${activeModel?.id}`}
						options={modelOptions}
						onChange={(value) => {
							const model = state.models.find((candidate) => `${candidate.provider}/${candidate.id}` === value);
							if (model) void setModel(model);
						}}
						dropUp
						prefix="MODEL"
						tipLabel="切换当前会话模型"
					/>
				) : activeModel ? (
					<span className={styles.lockedChip} {...lockedModelTip}>
						MODEL: {activeModel.provider}/{activeModel.id}
					</span>
				) : (
					<span className={styles.mutedLabel}>未连接模型</span>
				)}

				{thinkingOptions.length > 1 && activeModel && state.process === "running" ? (
					<HingeDropdown
						value={state.session?.thinkingLevel ?? "off"}
						options={thinkingOptions}
						onChange={(level) => void setThinking(level)}
						dropUp
						prefix="THINK"
						tipLabel="切换推理强度"
					/>
				) : (
					<span className={styles.lockedChip} {...lockedThinkTip}>
						THINK: {THINKING_LABELS[state.session?.thinkingLevel ?? "off"]}
					</span>
				)}

				<HingeDropdown
					value={state.thinkingDisplay}
					options={THINKING_DISPLAY_MODES}
					onChange={setThinkingDisplay}
					dropUp
					tipLabel="思考过程怎么显示"
				/>
			</div>

			<div className={styles.rightTools}>
				<input
					ref={fileInput}
					type="file"
					accept="image/*"
					multiple
					hidden
					onChange={(event) => {
						onAttachFiles([...(event.target.files ?? [])]);
						event.target.value = "";
					}}
				/>
				<button
					type="button"
					className="eng-icon-btn"
					data-active={hasImages ? "true" : "false"}
					onClick={pickFiles}
					{...attachTip}
				>
					<SvgIcon name="image" size={14} />
				</button>
				<button
					type="button"
					className="eng-icon-btn"
					data-context-trigger="true"
					data-active={contextOpen ? "true" : "false"}
					aria-expanded={contextOpen}
					onClick={() => setContextOpen((open) => !open)}
					{...contextTip}
				>
					<SvgIcon name="plus" size={14} />
				</button>

				{contextOpen ? (
					<div className={styles.contextMenu} data-context-menu="true" role="menu">
						<button
							type="button"
							role="menuitem"
							className={styles.contextItem}
							onClick={() => {
								setContextOpen(false);
								pickFiles();
							}}
						>
							<SvgIcon name="image" size={12} />
							<span>附加图片</span>
						</button>
						<button
							type="button"
							role="menuitem"
							className={styles.contextItem}
							onClick={() => {
								setContextOpen(false);
								onInsertToken("@");
							}}
						>
							<SvgIcon name="note" size={12} />
							<span>引用工作区文件</span>
						</button>
						<button
							type="button"
							role="menuitem"
							className={styles.contextItem}
							onClick={() => {
								setContextOpen(false);
								onInsertToken("/");
							}}
						>
							<SvgIcon name="terminal" size={12} />
							<span>快捷指令</span>
						</button>
						<button
							type="button"
							role="menuitem"
							className={styles.contextItem}
							disabled={state.running}
							onClick={() => {
								setContextOpen(false);
								void compact();
							}}
						>
							<SvgIcon name="compact" size={12} />
							<span>压缩上下文</span>
						</button>
					</div>
				) : null}

				<ComposerSendButton hasPayload={hasPayload} onSend={onSend} />
			</div>
		</div>
	);
}
