/**
 * API 端点: the two files pi reads at startup for model access, reached from the console.
 *
 * Two halves, two mechanisms. 默认模型 writes three leaves of the agent directory's
 * `settings.json` and waits for the next pi start, so it saves on demand and says so.
 * 供应商与凭证 edits `models.json` and `auth.json` through the panel, which owns its own
 * reload offer; embedding it here keeps one editing surface for a provider rather than a
 * second one that would drift.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { SettingsSnapshot } from "../../../api/types.ts";
import { SaveButton } from "../../../primitives/index.ts";
import { useConsole } from "../../../state/console-store.tsx";
import { ProvidersPanel } from "../../providers/ProvidersPanel.tsx";
import styles from "../SettingsControls.module.css";
import shellStyles from "../SettingsDialog.module.css";

/** The three leaves this section owns; everything else in the file is not its business. */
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

/**
 * A stored value that the running bridge does not offer — no pi process means no model
 * list at all — still has to be shown. A select whose value has no matching option silently
 * displays the first one, which would say "unset" about a file that says otherwise.
 */
function StoredOption({ value, known }: { value: string; known: boolean }) {
	if (value === "" || known) return null;
	return <option value={value}>{`${value}（当前列表里没有）`}</option>;
}

/** A settings value may be a number or a list; this section only ever reads strings. */
function textOf(values: Record<string, unknown>, key: string): string {
	const raw = values[key];
	return typeof raw === "string" ? raw : "";
}

export function EndpointsPane() {
	const { state, settings, saveSettings } = useConsole();
	const [snapshot, setSnapshot] = useState<SettingsSnapshot | null>(null);
	const [saved, setSaved] = useState<Defaults>(EMPTY);
	const [draft, setDraft] = useState<Defaults>(EMPTY);
	const [error, setError] = useState<string | null>(null);
	const [notice, setNotice] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);
	/** The button's check mark is a moment, not a state: the truth is `dirty` right after. */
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

	/** One row per provider the picker offers, in the order the picker shows them. */
	const providers = useMemo(() => {
		const seen = new Map<string, string>();
		for (const model of state.models) {
			if (!seen.has(model.provider)) seen.set(model.provider, model.provider);
		}
		return [...seen.keys()];
	}, [state.models]);

	/** Every model, or only the chosen provider's; an unset provider lists them all. */
	const models = useMemo(
		() => state.models.filter((model) => draft.provider === "" || model.provider === draft.provider),
		[state.models, draft.provider],
	);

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
			setNotice("已写入 settings.json；pi 下次启动时生效（在上面的供应商面板里可以现在重载）。");
			setError(null);
		} catch (failure) {
			setError(failure instanceof Error ? failure.message : "写入 settings.json 失败");
		} finally {
			setBusy(false);
		}
	};

	return (
		<div className={shellStyles.tabBody}>
			<section className={styles.group}>
				<h3 className={styles.groupTitle}>默认模型</h3>
				<p className={shellStyles.footnote}>
					新建会话时 pi 用的起点。写进 <code>{snapshot?.path ?? "settings.json"}</code>，重启 pi 后生效。
				</p>

				<div className={styles.groupCard}>
					<div className={styles.row}>
						<div className={styles.rowText}>
							<span className={styles.rowLabel}>供应商</span>
							<span className={styles.rowHint}>留空表示不指定，由 pi 用内置顺序挑。</span>
						</div>
						<select
							className={styles.select}
							value={draft.provider}
							aria-label="默认供应商"
							onChange={(event) => {
								// A model from another provider would point at a pair that does not exist,
								// so changing the box clears the model and asks for a new one.
								setDraft((current) => ({ ...current, provider: event.target.value, model: "" }));
							}}
						>
							<option value="">（不指定）</option>
							<StoredOption value={draft.provider} known={providers.includes(draft.provider)} />
							{providers.map((provider) => (
								<option key={provider} value={provider}>
									{provider}
								</option>
							))}
						</select>
					</div>

					<div className={styles.row}>
						<div className={styles.rowText}>
							<span className={styles.rowLabel}>模型</span>
							<span className={styles.rowHint}>
								{draft.provider === "" ? "全部可用模型。" : `${draft.provider} 的模型。`}
							</span>
						</div>
						<select
							className={styles.select}
							value={draft.model}
							aria-label="默认模型"
							onChange={(event) => setDraft((current) => ({ ...current, model: event.target.value }))}
						>
							<option value="">（不指定）</option>
							<StoredOption
								value={draft.model}
								known={models.some((model) => model.id === draft.model)}
							/>
							{models.map((model) => (
								<option key={`${model.provider}/${model.id}`} value={model.id}>
									{draft.provider === "" ? `${model.provider} / ${model.name}` : model.name}
								</option>
							))}
						</select>
					</div>

					<div className={styles.row}>
						<div className={styles.rowText}>
							<span className={styles.rowLabel}>思考级别</span>
							<span className={styles.rowHint}>这个模型默认花多少推理预算。</span>
						</div>
						<select
							className={styles.select}
							value={draft.thinking}
							aria-label="默认思考级别"
							onChange={(event) => setDraft((current) => ({ ...current, thinking: event.target.value }))}
						>
							<option value="">（不指定）</option>
							<StoredOption value={draft.thinking} known={state.thinkingLevels.some((level) => level === draft.thinking)} />
							{state.thinkingLevels.map((level) => (
								<option key={level} value={level}>
									{level}
								</option>
							))}
						</select>
					</div>
				</div>

				{error !== null ? <p className={shellStyles.errorText}>{error}</p> : null}
				{notice !== null ? <p className={shellStyles.footnote}>{notice}</p> : null}

				<div className={shellStyles.saveBar}>
					<span className={shellStyles.saveState}>
						{dirty ? "默认模型有未保存的改动" : snapshot?.problems.length ? "文件里有 pi 不接受的值" : "与磁盘一致"}
					</span>
					<div className={shellStyles.saveActions}>
						<button
							type="button"
							className={styles.plainButton}
							disabled={!dirty || busy}
							onClick={() => setDraft(saved)}
						>
							放弃改动
						</button>
						<SaveButton
							dirty={dirty}
							busy={busy}
							saved={justSaved}
							onSave={() => {
								setJustSaved(false);
								void save();
							}}
						/>
					</div>
				</div>
			</section>

			<section className={styles.group}>
				<h3 className={styles.groupTitle}>供应商与凭证</h3>
				<ProvidersPanel embedded />
			</section>
		</div>
	);
}
