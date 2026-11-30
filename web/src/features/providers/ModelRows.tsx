/**
 * The model half of a provider: the models it declares and the field-wise overrides it
 * applies to models pi already ships. Each row is one `<div>` of boxes, so a provider with
 * ten models stays one flat list rather than ten cards.
 */

import { SvgIcon } from "../../primitives/index.ts";
import { COST_FIELDS, type CostDraft, type ModelDraft, type OverrideDraft, type Problems } from "./draft.ts";
import editorStyles from "./ProviderEditor.module.css";
import panelStyles from "./ProvidersPanel.module.css";

/** A JSON box: red border and the parser's message while the text does not parse. */
function jsonField(
	label: string,
	text: string,
	onChange: (text: string) => void,
	error: string | undefined,
	placeholder?: string,
) {
	return (
		<label className={`${editorStyles.field} ${editorStyles.wide}`}>
			<span>{label}</span>
			<textarea
				rows={2}
				value={text}
				placeholder={placeholder}
				data-invalid={error === undefined ? "false" : "true"}
				onChange={(event) => onChange(event.target.value)}
			/>
			{error === undefined ? null : <span className={editorStyles.fieldError}>{error}</span>}
		</label>
	);
}

/** The four prices, in the order the bridge and pi name them. */
function costFields(cost: CostDraft, onChange: (cost: CostDraft) => void) {
	return COST_FIELDS.map(({ key, label }) => (
		<label key={key} className={editorStyles.numField}>
			<span>{label}</span>
			<input
				value={cost[key]}
				placeholder="未设置"
				inputMode="decimal"
				onChange={(event) => onChange({ ...cost, [key]: event.target.value })}
			/>
		</label>
	));
}

export interface ModelRowsProps {
	models: ModelDraft[];
	problems: Problems;
	onAdd: () => void;
	onRemove: (index: number) => void;
	onPatch: (index: number, changes: Partial<ModelDraft>) => void;
}

export function ModelRows({ models, problems, onAdd, onRemove, onPatch }: ModelRowsProps) {
	return (
		<div className={editorStyles.models}>
			<div className={editorStyles.modelsHead}>
				<span className={panelStyles.sectionTitle}>模型</span>
				<button type="button" className={panelStyles.textButton} onClick={onAdd}>
					+ 添加一行
				</button>
			</div>
			<span className={editorStyles.fieldHint}>价格按 $ / 百万 tokens 填，留空就是不写这一项。</span>
			{models.map((model, index) => (
				<div key={index} className={editorStyles.modelRow}>
					<input
						value={model.id}
						placeholder="模型 id（请求里发送的名字）"
						onChange={(event) => onPatch(index, { id: event.target.value })}
					/>
					<input
						value={model.name}
						placeholder="显示名（可选）"
						onChange={(event) => onPatch(index, { name: event.target.value })}
					/>
					<div className={editorStyles.modelMeta}>
						<label className={editorStyles.ctxField}>
							<span>上下文</span>
							<input
								value={model.contextWindow}
								placeholder="128000"
								inputMode="numeric"
								onChange={(event) => onPatch(index, { contextWindow: event.target.value })}
							/>
						</label>
						<label className={editorStyles.check}>
							<input
								type="checkbox"
								checked={model.reasoning}
								onChange={(event) => onPatch(index, { reasoning: event.target.checked })}
							/>
							<span>推理</span>
						</label>
						<label className={editorStyles.check}>
							<input
								type="checkbox"
								checked={model.image}
								onChange={(event) => onPatch(index, { image: event.target.checked })}
							/>
							<span>图片</span>
						</label>
						<button
							type="button"
							className={editorStyles.iconButton}
							aria-label="删除这一行模型"
							disabled={models.length === 1}
							onClick={() => onRemove(index)}
						>
							<SvgIcon name="close" size={10} />
						</button>
					</div>
					<div className={editorStyles.modelMeta}>{costFields(model.cost, (cost) => onPatch(index, { cost }))}</div>
					{jsonField(
						"samplingParams（JSON，OpenAI 兼容端点用）",
						model.samplingParams,
						(samplingParams) => onPatch(index, { samplingParams }),
						problems.json?.[`model.${index}.samplingParams`],
						'{"temperature": 0.2}',
					)}
				</div>
			))}
			{problems.models ? <span className={editorStyles.fieldError}>{problems.models}</span> : null}
			{problems.modelCost ? <span className={editorStyles.fieldError}>{problems.modelCost}</span> : null}
		</div>
	);
}

export interface OverrideRowsProps {
	overrides: OverrideDraft[];
	problems: Problems;
	onAdd: () => void;
	onRemove: (index: number) => void;
	onPatch: (index: number, changes: Partial<OverrideDraft>) => void;
}

export function OverrideRows({ overrides, problems, onAdd, onRemove, onPatch }: OverrideRowsProps) {
	return (
		<div className={editorStyles.models}>
			<div className={editorStyles.modelsHead}>
				<span className={panelStyles.sectionTitle}>模型覆盖</span>
				<button type="button" className={panelStyles.textButton} onClick={onAdd}>
					+ 添加覆盖
				</button>
			</div>
			<span className={editorStyles.fieldHint}>
				只改 pi 已内置模型的个别字段：价格按 $ / 百万 tokens，留空不改；cost 按数字、
				thinkingLevelMap 按档位合并，没填的保持文件里的值。
			</span>
			{overrides.map((override, index) => (
				<div key={index} className={editorStyles.overrideRow}>
					<input
						value={override.id}
						readOnly={override.existing}
						placeholder="模型 id，例如 claude-sonnet-5"
						onChange={(event) => onPatch(index, { id: event.target.value })}
					/>
					<input
						value={override.name}
						placeholder="显示名（可选）"
						onChange={(event) => onPatch(index, { name: event.target.value })}
					/>
					<div className={editorStyles.overrideMeta}>
						<label className={editorStyles.ctxField}>
							<span>推理</span>
							<select
								value={override.reasoning}
								onChange={(event) =>
									onPatch(index, { reasoning: event.target.value as OverrideDraft["reasoning"] })
								}
							>
								<option value="">不变</option>
								<option value="true">支持</option>
								<option value="false">不支持</option>
							</select>
						</label>
						<label className={editorStyles.numField}>
							<span>上下文</span>
							<input
								value={override.contextWindow}
								placeholder="不改"
								inputMode="numeric"
								onChange={(event) => onPatch(index, { contextWindow: event.target.value })}
							/>
						</label>
						<label className={editorStyles.numField}>
							<span>最大输出</span>
							<input
								value={override.maxTokens}
								placeholder="不改"
								inputMode="numeric"
								onChange={(event) => onPatch(index, { maxTokens: event.target.value })}
							/>
						</label>
						{override.fields.length > 0 ? (
							<span className={editorStyles.fieldHint}>已设置：{override.fields.join(" · ")}</span>
						) : null}
						<button
							type="button"
							className={editorStyles.iconButton}
							aria-label="移除这条模型覆盖"
							onClick={() => onRemove(index)}
						>
							<SvgIcon name="close" size={10} />
						</button>
					</div>
					<div className={editorStyles.overrideMeta}>
						{costFields(override.cost, (cost) => onPatch(index, { cost }))}
					</div>
					{jsonField(
						"samplingParams（JSON）",
						override.samplingParams,
						(samplingParams) => onPatch(index, { samplingParams }),
						problems.json?.[`override.${index}.samplingParams`],
						'{"temperature": 0.2}',
					)}
					{jsonField(
						"thinkingLevelMap（JSON，null 隐藏该档）",
						override.thinkingLevelMap,
						(thinkingLevelMap) => onPatch(index, { thinkingLevelMap }),
						problems.json?.[`override.${index}.thinkingLevelMap`],
						'{"off": null, "max": "max"}',
					)}
				</div>
			))}
			{problems.overrides ? <span className={editorStyles.fieldError}>{problems.overrides}</span> : null}
			{problems.overrideCost ? <span className={editorStyles.fieldError}>{problems.overrideCost}</span> : null}
		</div>
	);
}
