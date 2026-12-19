import { useCallback, useEffect, useRef, useState } from "react";
import type { ProviderSnapshot, SettingsSnapshot } from "../../../api/types.ts";
import { SvgIcon, SaveButton } from "../../../primitives/index.ts";
import { useConsole } from "../../../state/console-store.tsx";
import { ProvidersPanel } from "../../providers/ProvidersPanel.tsx";
import styles from "./EndpointsPane.module.css";
import shellStyles from "../SettingsDialog.module.css";

const DEFAULTS = {
	provider: "defaultProvider",
	model: "defaultModel",
	thinking: "defaultThinkingLevel",
} as const;

interface Defaults {
	provider: string;
	model: string;
	thinking: string;
}

const EMPTY: Defaults = { provider: "", model: "", thinking: "" };

function textOf(values: Record<string, unknown>, key: string): string {
	const raw = values[key];
	return typeof raw === "string" ? raw : "";
}

function modelValue(provider: string, id: string): string {
	return provider.length > 0 && id.length > 0 ? `${provider}/${id}` : "";
}

function StoredModelOption({ value, known }: { value: string; known: boolean }) {
	if (value === "" || known) return null;
	return <option value={value}>{`${value}（当前列表里没有）`}</option>;
}

function CopyPath({ path, label }: { path: string; label: string }) {
	const [copied, setCopied] = useState(false);
	return (
		<div className={styles.pathRow}>
			<code title={path}>{path}</code>
			<button
				type="button"
				className={styles.copyPath}
				aria-label={`复制${label}路径`}
				title={`复制${label}路径`}
				onClick={() => {
					void navigator.clipboard?.writeText(path).then(() => {
						setCopied(true);
						window.setTimeout(() => setCopied(false), 1200);
					});
				}}
			>
				<SvgIcon name={copied ? "check" : "copy"} size={14} />
			</button>
		</div>
	);
}

export function EndpointsPane() {
	const { state, settings, saveSettings } = useConsole();
	const [snapshot, setSnapshot] = useState<SettingsSnapshot | null>(null);
	const [providerSnapshot, setProviderSnapshot] = useState<ProviderSnapshot | null>(null);
	const [saved, setSaved] = useState<Defaults>(EMPTY);
	const [draft, setDraft] = useState<Defaults>(EMPTY);
	const [error, setError] = useState<string | null>(null);
	const [notice, setNotice] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);
	const [justSaved, setJustSaved] = useState(false);
	const savedTimerRef = useRef<number | null>(null);

	const load = useCallback(async () => {
		try {
			const next = await settings("agent");
			const values = next.values;
			const found: Defaults = {
				provider: textOf(values, DEFAULTS.provider),
				model: textOf(values, DEFAULTS.model),
				thinking: textOf(values, DEFAULTS.thinking),
			};
			setSnapshot(next);
			setSaved(found);
			setDraft(found);
			setError(null);
		} catch (failure) {
			setError(failure instanceof Error ? failure.message : "读取 settings.json 失败");
		}
	}, [settings]);

	useEffect(() => {
		void load();
	}, [load]);

	useEffect(
		() => () => {
			if (savedTimerRef.current !== null) window.clearTimeout(savedTimerRef.current);
		},
		[],
	);

	const models = state.models;
	const selectedModel = modelValue(draft.provider, draft.model);
	const dirty = draft.provider !== saved.provider || draft.model !== saved.model || draft.thinking !== saved.thinking;

	const save = async () => {
		const patch: Record<string, string> = {};
		if (draft.provider !== saved.provider) patch[DEFAULTS.provider] = draft.provider;
		if (draft.model !== saved.model) patch[DEFAULTS.model] = draft.model;
		if (draft.thinking !== saved.thinking) patch[DEFAULTS.thinking] = draft.thinking;
		if (Object.keys(patch).length === 0) return;
		setBusy(true);
		setNotice(null);
		try {
			const next = await saveSettings("agent", patch);
			setSnapshot(next);
			const values = next.values;
			const written: Defaults = {
				provider: textOf(values, DEFAULTS.provider),
				model: textOf(values, DEFAULTS.model),
				thinking: textOf(values, DEFAULTS.thinking),
			};
			setSaved(written);
			setDraft(written);
			setJustSaved(true);
			if (savedTimerRef.current !== null) window.clearTimeout(savedTimerRef.current);
			savedTimerRef.current = window.setTimeout(() => setJustSaved(false), 1400);
			setNotice("默认模型已保存；pi 下次启动时生效。");
			setError(null);
		} catch (failure) {
			setError(failure instanceof Error ? failure.message : "写入 settings.json 失败");
		} finally {
			setBusy(false);
		}
	};

	return (
		<div className={`${shellStyles.tabBody} ${styles.endpoints}`}>
			<section className={styles.group}>
				<div className={styles.groupHeading}>
					<div>
						<h3 className={styles.groupTitle}>默认模型</h3>
						<p className={shellStyles.footnote}>新建会话时使用的模型和思考级别。</p>
					</div>
				</div>

				<div className={styles.groupCard}>
					<div className={styles.row}>
						<div className={styles.rowText}>
							<span className={styles.rowLabel}>默认模型</span>
							<span className={styles.rowHint}>供应商和模型会一起保存，避免组合错配。</span>
						</div>
						<select
							className={styles.select}
							value={selectedModel}
							aria-label="默认模型"
							onChange={(event) => {
								const [provider = "", ...id] = event.target.value.split("/");
								setDraft((current) => ({ ...current, provider, model: id.join("/") }));
							}}
						>
							<option value="">（不指定）</option>
							<StoredModelOption value={selectedModel} known={models.some((model) => modelValue(model.provider, model.id) === selectedModel)} />
							{models.map((model) => (
								<option key={modelValue(model.provider, model.id)} value={modelValue(model.provider, model.id)}>
									{model.provider} / {model.name}
								</option>
							))}
						</select>
					</div>

					<div className={styles.row}>
						<div className={styles.rowText}>
							<span className={styles.rowLabel}>思考级别</span>
							<span className={styles.rowHint}>这个模型默认使用的推理预算。</span>
						</div>
						<select
							className={styles.select}
							value={draft.thinking}
							aria-label="默认思考级别"
							onChange={(event) => setDraft((current) => ({ ...current, thinking: event.target.value }))}
						>
							<option value="">（不指定）</option>
							{state.thinkingLevels.map((level) => <option key={level} value={level}>{level}</option>)}
						</select>
					</div>
				</div>

				{error !== null ? <p className={shellStyles.errorText}>{error}</p> : null}
				{notice !== null ? <p className={shellStyles.footnote}>{notice}</p> : null}
				<div className={styles.saveBar}>
					<span className={shellStyles.saveState}>{dirty ? "默认模型有未保存的改动" : snapshot?.problems.length ? "文件里有 pi 不接受的值" : "与磁盘一致"}</span>
					<div className={shellStyles.saveActions}>
						<button type="button" className={styles.plainButton} disabled={!dirty || busy} onClick={() => setDraft(saved)}>放弃改动</button>
						<SaveButton dirty={dirty} busy={busy} saved={justSaved} onSave={() => { setJustSaved(false); void save(); }} />
					</div>
				</div>
			</section>

			<section className={styles.group}>
				<div className={styles.groupHeading}>
					<h3 className={styles.groupTitle}>供应商</h3>
				</div>
				<ProvidersPanel embedded onSnapshotChange={setProviderSnapshot} />
			</section>

			<section className={styles.group}>
				<div className={styles.groupHeading}>
					<div>
						<h3 className={styles.groupTitle}>本地配置文件</h3>
						<p className={shellStyles.footnote}>点击复制路径；密钥文件不会回传到界面。</p>
					</div>
				</div>
				<div className={styles.pathsCard}>
					{providerSnapshot ? <>
						<CopyPath path={providerSnapshot.modelsFile} label="models.json" />
						<CopyPath path={providerSnapshot.authFile} label="auth.json" />
					</> : <span className={shellStyles.footnote}>正在读取配置路径…</span>}
				</div>
			</section>
		</div>
	);
}
