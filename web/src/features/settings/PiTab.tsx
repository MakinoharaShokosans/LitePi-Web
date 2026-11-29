/**
 * The file-backed half of the settings dialog: pi's agent-directory `settings.json`.
 *
 * The write is field-wise, not a whole-file rewrite: the bridge merges only what changed
 * and keeps every key this tab does not show, so an operator who hand-edited `theme` or
 * `terminal` does not lose it by pressing Save here. Because pi reads the file once, at
 * startup, saving marks the config stale instead of pretending the change is live.
 */

import { useCallback, useEffect, useState } from "react";
import type { SettingField, SettingGroup, SettingsSnapshot } from "../../api/types.ts";
import { useConsole } from "../../state/console-store.tsx";
import { FieldInput, FieldRow } from "./fields.tsx";
import styles from "./SettingsDialog.module.css";

const GROUP_LABELS: Record<SettingGroup, string> = {
	model: "模型与思考",
	interaction: "交互",
	tools: "工具",
	compaction: "压缩",
	network: "网络与重试",
	shell: "Shell",
	resources: "资源",
};

const GROUP_ORDER: SettingGroup[] = ["model", "interaction", "tools", "compaction", "network", "shell", "resources"];

/** What one field of `settings.json` may hold; a value of another shape is not shown. */
type SettingValue = string | number | boolean | string[] | undefined;

/**
 * Reads one value at the boundary, narrowed by the descriptor's kind. The file is JSON an
 * operator may have hand-edited, so a value of the wrong shape is dropped here rather than
 * handed to a control that would render it as text.
 */
function readValue(field: SettingField, values: Record<string, unknown>): SettingValue {
	const raw = values[field.path];
	switch (field.kind) {
		case "boolean":
			return typeof raw === "boolean" ? raw : undefined;
		case "number":
			return typeof raw === "number" ? raw : undefined;
		case "string":
		case "enum":
			return typeof raw === "string" ? raw : undefined;
		case "string-list":
			return Array.isArray(raw) && raw.every((entry) => typeof entry === "string")
				? (raw as string[])
				: undefined;
	}
}

/** Two values are the same when their JSON is: lists and numbers compare without tricks. */
function same(left: SettingValue, right: SettingValue): boolean {
	return JSON.stringify(left ?? null) === JSON.stringify(right ?? null);
}

export function PiTab() {
	const { state, settings, saveSettings, reloadModels } = useConsole();
	const [snapshot, setSnapshot] = useState<SettingsSnapshot | null>(null);
	const [draft, setDraft] = useState<Record<string, unknown>>({});
	const [error, setError] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);

	const load = useCallback(async () => {
		try {
			const next = await settings("agent");
			setSnapshot(next);
			setDraft({});
			setError(null);
		} catch (failure) {
			setError(failure instanceof Error ? failure.message : "读取 settings.json 失败");
		}
	}, [settings]);

	useEffect(() => {
		void load();
	}, [load]);

	if (error !== null) {
		return (
			<div className={styles.tabBody}>
				<p className={styles.errorText}>{error}</p>
				<button type="button" className={styles.plainButton} onClick={() => void load()}>
					重试
				</button>
			</div>
		);
	}

	if (snapshot === null) return <p className={styles.empty}>正在读取 settings.json…</p>;

	const dirtyCount = Object.keys(draft).length;

	const valueOf = (field: SettingField): SettingValue =>
		field.path in draft ? readValue(field, draft) : readValue(field, snapshot.values);

	const setField = (field: SettingField, incoming: unknown) => {
		// The control hands back whatever it parsed; the descriptor is what decides the shape.
		const value = readValue(field, { [field.path]: incoming });
		setDraft((current) => {
			const next = { ...current };
			// Going back to the file's own value un-dirties the row: a save of nothing is a write.
			if (same(value, readValue(field, snapshot.values))) delete next[field.path];
			else next[field.path] = value;
			return next;
		});
	};

	const save = async () => {
		setBusy(true);
		try {
			const next = await saveSettings("agent", draft);
			setSnapshot(next);
			setDraft({});
			setError(null);
		} catch (failure) {
			setError(failure instanceof Error ? failure.message : "保存失败");
		} finally {
			setBusy(false);
		}
	};

	return (
		<div className={styles.tabBody}>
			<p className={styles.pathLine} title={snapshot.path}>
				{snapshot.path}
				{snapshot.exists ? "" : " · 还不存在，保存时创建"}
			</p>

			{snapshot.problems.length > 0 ? (
				<ul className={styles.problemList}>
					{snapshot.problems.map((problem) => (
						<li key={problem}>{problem}</li>
					))}
				</ul>
			) : null}

			{GROUP_ORDER.filter((group) => snapshot.fields.some((field) => field.group === group)).map((group) => (
				<section key={group} className={styles.group}>
					<h3 className={styles.groupTitle}>{GROUP_LABELS[group]}</h3>
					{snapshot.fields
						.filter((field) => field.group === group)
						.map((field) => (
							<FieldRow key={field.path} field={field} dirty={field.path in draft}>
								<FieldInput field={field} value={valueOf(field)} disabled={busy} onChange={(value) => setField(field, value)} />
							</FieldRow>
						))}
				</section>
			))}

			{snapshot.unknownKeys.length > 0 ? (
				<p className={styles.footnote}>
					这个控制台不管这些字段，保存时原样保留：{snapshot.unknownKeys.join("、")}
				</p>
			) : null}

			<div className={styles.saveBar}>
				<span className={styles.saveState}>
					{dirtyCount === 0 ? (state.configStale ? "已写入 · 等 pi 重载" : "没有改动") : `未保存 ${dirtyCount} 项`}
				</span>
				<div className={styles.saveActions}>
					{state.configStale ? (
						<button type="button" className={styles.plainButton} onClick={() => void reloadModels()}>
							重载 pi
						</button>
					) : null}
					<button
						type="button"
						className={styles.plainButton}
						disabled={dirtyCount === 0 || busy}
						onClick={() => setDraft({})}
					>
						放弃
					</button>
					<button type="button" className={styles.primaryButton} disabled={dirtyCount === 0 || busy} onClick={() => void save()}>
						{busy ? "保存中…" : "保存"}
					</button>
				</div>
			</div>
		</div>
	);
}
