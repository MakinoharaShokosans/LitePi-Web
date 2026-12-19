import type { ThinkingLevel } from "../../../api/types.ts";
import { HingeDropdown, type HingeOption, useLeadTip } from "../../../primitives/index.ts";
import { type ConsoleState, type ThinkingDisplayMode, useConsole } from "../../../state/console-store.tsx";
import styles from "./EngineeringComposer.module.css";
import { ComposerSendButton } from "./ComposerInput.tsx";

const THINKING_DISPLAY_MODES: HingeOption<ThinkingDisplayMode>[] = [
	{ value: "collapsed", label: "思考折叠", icon: "foldClosed" },
	{ value: "expanded", label: "思考展开", icon: "foldOpen" },
	{ value: "hidden", label: "思考隐藏", icon: "foldHidden" },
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

const THINKING_METER: Record<ThinkingLevel, number> = {
	off: 0,
	minimal: 1,
	low: 1,
	medium: 2,
	high: 3,
	xhigh: 4,
	max: 4,
};

export const MODEL_TRIGGER_ID = "litepi-model-trigger";

export function canSwitchModel(state: ConsoleState): boolean {
	return state.process === "running" && state.session?.model !== undefined && state.models.length > 0;
}

export interface ComposerControlsProps {
	hasPayload: boolean;
	onSend: () => void;
}

export function ComposerControls({ hasPayload, onSend }: ComposerControlsProps) {
	const { state, setModel, setThinking, setThinkingDisplay } = useConsole();
	const lockedThinkTip = useLeadTip("当前模型不支持切换推理强度");
	const lockedModelTip = useLeadTip(
		state.process === "running" ? "这个 bridge 还没读到模型列表" : "会话进程未运行",
	);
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
		meter: THINKING_METER[level],
		mono: true,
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
					<span className={styles.lockedChip} {...lockedModelTip}>MODEL: {activeModel.provider}/{activeModel.id}</span>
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
					<span className={styles.lockedChip} {...lockedThinkTip}>THINK: {THINKING_LABELS[state.session?.thinkingLevel ?? "off"]}</span>
				)}

				<HingeDropdown
					value={state.thinkingDisplay}
					options={THINKING_DISPLAY_MODES}
					onChange={setThinkingDisplay}
					dropUp
					variant="cjk"
					tipLabel="思考过程怎么显示"
				/>
			</div>
			<div className={styles.rightTools}>
				<ComposerSendButton hasPayload={hasPayload} onSend={onSend} />
			</div>
		</div>
	);
}
