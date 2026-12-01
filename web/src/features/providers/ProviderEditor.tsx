/**
 * The form for the provider the panel is editing: where it points, where its credential
 * comes from, and the fields most endpoints never need. The shell owns the draft; this file
 * only turns it into boxes and reports what was typed.
 */

import type { ProviderCatalogEntry, ProviderProbe } from "../../api/types.ts";
import { Combobox, type ComboboxOption, SvgIcon, useLeadTip } from "../../primitives/index.ts";
import { API_PRESETS, EMPTY_COST, EMPTY_MODEL, EMPTY_OVERRIDE } from "./draft.ts";
import type { Draft, ModelDraft, OverrideDraft, Problems } from "./draft.ts";
import { ModelRows, OverrideRows } from "./ModelRows.tsx";
import styles from "./ProviderEditor.module.css";
import panelStyles from "./ProvidersPanel.module.css";

/** A probe is either not started, running, or a result the form has to translate. */
export type Probe = { kind: "idle" } | { kind: "busy" } | { kind: "done"; result: ProviderProbe };

/**
 * Three levels, because "通过" hides the difference between a model list and a bare 200:
 * an endpoint that answers but lists nothing still cannot pick a model on its own.
 */
function probeResult(result: ProviderProbe): { level: "reachable" | "empty" | "unreachable"; headline: string } {
	const counted = /(\d+)\s*个模型/.exec(result.detail);
	if (!result.ok) return { level: "unreachable", headline: "不可达" };
	if (counted?.[1] === undefined) return { level: "empty", headline: "端点可达，但没有模型列表" };
	return { level: "reachable", headline: `端点可达 · 列出 ${counted[1]} 个模型` };
}

export interface ProviderEditorProps {
	draft: Draft;
	/** Field hints: empty until a field was touched or 保存 was pressed. */
	problems: Problems;
	busy: boolean;
	probe: Probe;
	/** Every provider the id picker offers. */
	catalog: ProviderCatalogEntry[];
	onPatch: (changes: Partial<Draft>) => void;
	onPatchModel: (index: number, changes: Partial<ModelDraft>) => void;
	onPatchOverride: (index: number, changes: Partial<OverrideDraft>) => void;
	onSave: () => void;
	onCancel: () => void;
	onProbe: () => void;
}

export function ProviderEditor({
	draft,
	problems,
	busy,
	probe,
	catalog,
	onPatch,
	onPatchModel,
	onPatchOverride,
	onSave,
	onCancel,
	onProbe,
}: ProviderEditorProps) {
	const checkTip = useLeadTip("只验证地址与密钥能读到模型列表");

	const catalogOptions: ComboboxOption[] = catalog.map((entry) => ({
		value: entry.id,
		label: entry.name,
		meta: entry.id,
		badge: entry.credential === null ? "未配置" : entry.oauthCredential ? "账号登录" : "已配置",
		...(entry.credential !== null ? { badgeState: "on" as const } : {}),
	}));
	const apiOptions: ComboboxOption[] = API_PRESETS.map((preset) => ({ value: preset, label: preset }));

	const addModel = () =>
		onPatch({ models: [...draft.models, { ...EMPTY_MODEL, contextWindow: "128000", cost: { ...EMPTY_COST } }] });
	const removeModel = (index: number) => onPatch({ models: draft.models.filter((_, at) => at !== index) });
	const addOverride = () =>
		onPatch({ modelOverrides: [...draft.modelOverrides, { ...EMPTY_OVERRIDE, cost: { ...EMPTY_COST } }] });
	const removeOverride = (index: number) =>
		onPatch({ modelOverrides: draft.modelOverrides.filter((_, at) => at !== index) });

	return (
		<section className={panelStyles.section} data-editing="true">
			<div className={panelStyles.sectionHead}>
				<span className={panelStyles.sectionTitle}>
					{draft.existing ? `编辑 ${draft.id}` : "接入新供应商"}
				</span>
				<div className={panelStyles.sectionActions}>
					{draft.existing ? (
						<button
							type="button"
							className={panelStyles.textButton}
							onClick={onProbe}
							disabled={busy || probe.kind === "busy"}
							{...checkTip}
						>
							检查端点
						</button>
					) : null}
					<button type="button" className={panelStyles.textButton} onClick={onCancel}>
						取消
					</button>
					<button
						type="button"
						className={panelStyles.actionButton}
						data-primary="true"
						onClick={onSave}
						// Enabled on purpose: pressing it is what reveals the field hints.
						disabled={busy}
					>
						保存
					</button>
				</div>
			</div>

			{probe.kind === "busy" ? <div className={styles.probe}>正在探测模型列表 …</div> : null}
			{probe.kind === "done" ? (
				<div className={styles.probe} data-level={probeResult(probe.result).level}>
					<span className={styles.probeHeadline}>{probeResult(probe.result).headline}</span>
					<span className={styles.probeDetail}>{probe.result.detail}</span>
					<span className={styles.probeMs}>{probe.result.ms}ms</span>
				</div>
			) : null}
			{/* Said every time: "可达" is not "能对话", and the difference costs money. */}
			<span className={styles.probeNote}>只验证地址与密钥能读到模型列表，不验证能否完成一次对话。</span>

			<div className={styles.grid}>
				<label className={styles.field}>
					<span>供应商 id</span>
					{draft.existing ? (
						<input value={draft.id} readOnly />
					) : (
						<Combobox
							value={draft.id}
							options={catalogOptions}
							onChange={(id) => onPatch({ id })}
							ariaLabel="供应商 id"
							placeholder="搜索内置供应商，或输入自定义 id"
							allowCustom
						/>
					)}
					{draft.existing ? (
						<span className={styles.fieldHint}>建好后不可改，改名请新建一个</span>
					) : null}
					{problems.id ? <span className={styles.fieldError}>{problems.id}</span> : null}
				</label>
				<label className={styles.field}>
					<span>显示名（可选）</span>
					<input
						value={draft.name}
						placeholder="我的兼容端点"
						onChange={(event) => onPatch({ name: event.target.value })}
					/>
				</label>
				<label className={`${styles.field} ${styles.wide}`}>
					<span>baseUrl</span>
					<input
						value={draft.baseUrl}
						placeholder="https://api.example.com/v1"
						data-invalid={problems.baseUrl === undefined ? "false" : "true"}
						onChange={(event) => onPatch({ baseUrl: event.target.value })}
					/>
					{problems.baseUrl ? <span className={styles.fieldError}>{problems.baseUrl}</span> : null}
				</label>
				<label className={styles.field}>
					<span>api（请求格式）</span>
					<Combobox
						value={draft.api}
						options={apiOptions}
						onChange={(api) => onPatch({ api })}
						ariaLabel="api"
						placeholder="openai-completions"
						allowCustom
					/>
					{problems.api ? <span className={styles.fieldError}>{problems.api}</span> : null}
				</label>
				<label className={styles.field}>
					<span>API 密钥{draft.existing ? "（已保存则留空）" : ""}</span>
					<input
						type="password"
						autoComplete="off"
						value={draft.apiKey}
						placeholder={draft.existing ? "输入以替换已保存的密钥" : "sk-… 或 $ENV_VAR"}
						onChange={(event) => onPatch({ apiKey: event.target.value, apiKeyTouched: true })}
					/>
				</label>
			</div>

			{/* 高级: the provider fields most endpoints never need, so they stay below the fold. */}
			<div className={styles.models}>
				<div className={styles.modelsHead}>
					<span className={panelStyles.sectionTitle}>高级</span>
					<button
						type="button"
						className={panelStyles.textButton}
						onClick={() => onPatch({ headers: [...draft.headers, { name: "", value: "" }] })}
					>
						+ 添加请求头
					</button>
				</div>
				{draft.headers.length === 0 ? (
					<span className={styles.fieldHint}>
						请求头随每个请求发送；值可以是字面值、$ENV_VAR 或 !command。
					</span>
				) : null}
				{draft.headers.map((header, index) => (
					<div key={index} className={styles.headerRow}>
						<input
							value={header.name}
							placeholder="请求头名称，例如 X-Title"
							onChange={(event) =>
								onPatch({
									headers: draft.headers.map((row, at) =>
										at === index ? { ...row, name: event.target.value } : row,
									),
								})
							}
						/>
						{/* Write-only: a stored value is never sent back, so the box only ever shows a hint. */}
						<input
							value={header.value}
							autoComplete="off"
							placeholder={header.name.trim().length > 0 ? "已存" : "值"}
							onChange={(event) =>
								onPatch({
									headers: draft.headers.map((row, at) =>
										at === index ? { ...row, value: event.target.value } : row,
									),
								})
							}
						/>
						<button
							type="button"
							className={styles.iconButton}
							aria-label="删除这个请求头"
							onClick={() => onPatch({ headers: draft.headers.filter((_, at) => at !== index) })}
						>
							<SvgIcon name="close" size={12} />
						</button>
					</div>
				))}
				{problems.headers ? <span className={styles.fieldError}>{problems.headers}</span> : null}
				{/* compat: one box, so it is written out rather than through a helper. */}
				<label className={`${styles.field} ${styles.wide}`}>
					<span>compat（JSON，留空表示不改动）</span>
					<textarea
						rows={2}
						value={draft.compat}
						placeholder='{"supportsDeveloperRole": false}'
						data-invalid={problems.json?.compat === undefined ? "false" : "true"}
						onChange={(event) => onPatch({ compat: event.target.value })}
					/>
					{problems.json?.compat === undefined ? null : (
						<span className={styles.fieldError}>{problems.json.compat}</span>
					)}
				</label>
				<div className={styles.grid}>
					<label className={styles.field}>
						<span>登录方式</span>
						<select
							value={draft.oauth}
							onChange={(event) => onPatch({ oauth: event.target.value === "radius" ? "radius" : "" })}
						>
							<option value="">无</option>
							<option value="radius">Radius 账号</option>
						</select>
						<span className={styles.fieldHint}>需要 baseUrl；保存只新增，不清掉文件里已有的。</span>
					</label>
					<label className={styles.check}>
						<input
							type="checkbox"
							checked={draft.authHeader}
							onChange={(event) => onPatch({ authHeader: event.target.checked })}
						/>
						<span>authHeader（密钥以 Authorization: Bearer 发送）</span>
					</label>
				</div>
			</div>

			<ModelRows
				models={draft.models}
				problems={problems}
				onAdd={addModel}
				onRemove={removeModel}
				onPatch={onPatchModel}
			/>

			<OverrideRows
				overrides={draft.modelOverrides}
				problems={problems}
				onAdd={addOverride}
				onRemove={removeOverride}
				onPatch={onPatchOverride}
			/>
		</section>
	);
}
