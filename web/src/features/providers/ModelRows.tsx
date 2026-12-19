import type { ModelDraft, Problems } from "./draft.ts";
import editorStyles from "./ProviderEditor.module.css";
import panelStyles from "./ProvidersPanel.module.css";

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
				<span className={panelStyles.sectionTitle}>模型列表</span>
				<button type="button" className={panelStyles.textButton} onClick={onAdd}>添加模型</button>
			</div>
			{models.map((model, index) => (
				<div key={index} className={editorStyles.modelRow}>
					<input aria-label={`模型 ${index + 1} ID`} value={model.id} placeholder="模型 ID" onChange={(event) => onPatch(index, { id: event.target.value })} />
					<input aria-label={`模型 ${index + 1} 名称`} value={model.name} placeholder="名称或昵称" onChange={(event) => onPatch(index, { name: event.target.value })} />
					<label className={editorStyles.contextField}><span>上下文</span><input aria-label={`模型 ${index + 1} 上下文窗口`} inputMode="numeric" value={model.contextWindow} placeholder="128000" onChange={(event) => onPatch(index, { contextWindow: event.target.value })} /></label>
					<button type="button" className={editorStyles.removeModelButton} aria-label={`移除模型 ${model.name || model.id || index + 1}`} disabled={models.length === 1} onClick={() => onRemove(index)}>移除</button>
				</div>
			))}
			{problems.models ? <span className={editorStyles.fieldError}>{problems.models}</span> : null}
		</div>
	);
}
