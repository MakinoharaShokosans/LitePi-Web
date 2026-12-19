import { useState } from "react";
import type { ProviderCatalogEntry, ProviderProbe } from "../../api/types.ts";
import { Combobox, type ComboboxOption, SvgIcon } from "../../primitives/index.ts";
import { API_PRESETS, EMPTY_COST, EMPTY_MODEL } from "./draft.ts";
import type { Draft, ModelDraft, OverrideDraft, Problems } from "./draft.ts";
import { ModelRows } from "./ModelRows.tsx";
import styles from "./ProviderEditor.module.css";
import panelStyles from "./ProvidersPanel.module.css";

export type Probe = { kind: "idle" } | { kind: "busy" } | { kind: "done"; result: ProviderProbe };

function probeResult(result: ProviderProbe): { level: "reachable" | "empty" | "unreachable"; headline: string } {
	if (!result.ok) return { level: "unreachable", headline: "获取失败" };
	return { level: "reachable", headline: "模型列表已获取" };
}

export interface ProviderEditorProps {
	draft: Draft;
	problems: Problems;
	busy: boolean;
	probe: Probe;
	catalog: ProviderCatalogEntry[];
	onPatch: (changes: Partial<Draft>) => void;
	onPatchModel: (index: number, changes: Partial<ModelDraft>) => void;
	onPatchOverride: (index: number, changes: Partial<OverrideDraft>) => void;
	onSave: () => void;
	onCancel: () => void;
	onProbe: () => void;
}

export function ProviderEditor({ draft, problems, busy, probe, catalog, onPatch, onPatchModel, onSave, onCancel, onProbe }: ProviderEditorProps) {
	const [keyVisible, setKeyVisible] = useState(false);
	const catalogOptions: ComboboxOption[] = catalog.map((entry) => ({
		value: entry.id,
		label: entry.name,
		meta: entry.id,
		badge: entry.credential === null ? "未配置" : entry.oauthCredential ? "账号登录" : "已配置",
		...(entry.credential !== null ? { badgeState: "on" as const } : {}),
	}));
	const apiOptions: ComboboxOption[] = API_PRESETS.map((preset) => ({ value: preset, label: preset }));
	const addModel = () => onPatch({ models: [...draft.models, { ...EMPTY_MODEL, contextWindow: "", cost: { ...EMPTY_COST } }] });
	const removeModel = (index: number) => onPatch({ models: draft.models.filter((_, at) => at !== index) });

	return (
		<section className={panelStyles.section} data-editing="true">
			<div className={panelStyles.sectionHead}>
				<span className={panelStyles.sectionTitle}>{draft.existing ? `编辑 ${draft.id}` : "接入新供应商"}</span>
				<div className={panelStyles.sectionActions}>
					<button type="button" className={panelStyles.textButton} onClick={onProbe} disabled={busy || probe.kind === "busy"}>获取模型</button>
					<button type="button" className={panelStyles.textButton} onClick={onCancel}>取消</button>
					<button type="button" className={panelStyles.actionButton} data-primary="true" onClick={onSave} disabled={busy}>保存</button>
				</div>
			</div>

			{probe.kind === "busy" ? <div className={styles.probe}>正在获取模型列表…</div> : null}
			{probe.kind === "done" ? (
				<div className={styles.probe} data-level={probeResult(probe.result).level}>
					<span className={styles.probeHeadline}>{probeResult(probe.result).headline}</span>
					<span className={styles.probeDetail}>{probe.result.detail}</span>
					<span className={styles.probeMs}>{probe.result.ms}ms</span>
				</div>
			) : null}

			<div className={styles.grid}>
				<label className={styles.field}>
					<span>供应商 ID</span>
					{draft.existing ? <input value={draft.id} readOnly /> : <Combobox value={draft.id} options={catalogOptions} onChange={(id) => onPatch({ id })} ariaLabel="供应商 ID" placeholder="输入供应商 ID" allowCustom />}
					{problems.id ? <span className={styles.fieldError}>{problems.id}</span> : null}
				</label>
				<label className={styles.field}><span>显示名</span><input value={draft.name} placeholder="我的兼容端点" onChange={(event) => onPatch({ name: event.target.value })} /></label>
				<label className={`${styles.field} ${styles.wide}`}><span>Base URL</span><input value={draft.baseUrl} placeholder="https://api.example.com/v1" data-invalid={problems.baseUrl === undefined ? "false" : "true"} onChange={(event) => onPatch({ baseUrl: event.target.value })} />{problems.baseUrl ? <span className={styles.fieldError}>{problems.baseUrl}</span> : null}</label>
				<label className={styles.field}><span>API 请求格式</span><Combobox value={draft.api} options={apiOptions} onChange={(api) => onPatch({ api })} ariaLabel="API 请求格式" placeholder="openai-completions" allowCustom />{problems.api ? <span className={styles.fieldError}>{problems.api}</span> : null}</label>
				<label className={`${styles.field} ${styles.secretField}`}>
					<span>API 密钥</span>
					<div className={styles.secretControl}>
						<input type={keyVisible ? "text" : "password"} autoComplete="off" value={draft.apiKey} placeholder={draft.existing ? "留空保持现有密钥" : "粘贴 API 密钥"} onChange={(event) => onPatch({ apiKey: event.target.value, apiKeyTouched: true })} />
						<button type="button" className={styles.iconButton} aria-label={keyVisible ? "隐藏 API 密钥" : "显示 API 密钥"} onClick={() => setKeyVisible((visible) => !visible)}><SvgIcon name={keyVisible ? "close" : "view"} size={15} /></button>
					</div>
				</label>
			</div>

			<ModelRows models={draft.models} problems={problems} onAdd={addModel} onRemove={removeModel} onPatch={onPatchModel} />
		</section>
	);
}
