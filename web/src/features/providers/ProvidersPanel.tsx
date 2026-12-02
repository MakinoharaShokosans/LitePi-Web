/**
 * Provider settings: one list of every provider pi can use, the models each one declares
 * and where its credential comes from.
 *
 * This file owns the draft and the conversation with the bridge — fetch, save, remove,
 * probe, reload — and composes the three pieces that render it: ProviderList for the rail,
 * ProviderEditor for the form of the selected provider, ModelRows for the model rows.
 */

import { useEffect, useRef, useState } from "react";
import type { ProviderSnapshot, ProviderView } from "../../api/types.ts";
import { BlueprintConfirmModal, BlueprintModal, SvgIcon, useLeadTip } from "../../primitives/index.ts";
import { useConsole } from "../../state/console-store.tsx";
import { EMPTY_DRAFT, EMPTY_MODEL, draftFrom, problemsOf, toInput } from "./draft.ts";
import type { Draft, ModelDraft, OverrideDraft } from "./draft.ts";
import editorStyles from "./ProviderEditor.module.css";
import { ProviderEditor, type Probe } from "./ProviderEditor.tsx";
import { ProviderList } from "./ProviderList.tsx";
import styles from "./ProvidersPanel.module.css";

/** What a reload of pi takes effect on: every session holding a process, busy ones later. */
function effectOf(live: number, busy: number): string {
	if (live === 0) return "当前没有正在运行的会话，下次启动 pi 时会读到新配置";
	if (busy === 0) return `已对 ${live} 个会话生效`;
	return `已对 ${live} 个会话生效（${busy} 个将在回合结束后重载）`;
}

function messageOf(cause: unknown): string {
	return cause instanceof Error ? cause.message : String(cause);
}

export function ProvidersPanel({
	open = true,
	onClose = () => {},
	embedded = false,
}: {
	/** Embedded sections are always open: there is no close button of their own. */
	open?: boolean;
	onClose?: () => void;
	/** Rendered as a section of another dialog: no frame, no title bar. */
	embedded?: boolean;
}) {
	const {
		state,
		providers,
		saveProvider,
		removeProvider,
		setProviderKey,
		signOutProvider,
		reloadModels,
		probeProvider,
	} = useConsole();
	// The console rebuilds these callbacks on every render; a ref keeps them out of
	// effect dependencies so the panel fetches once per opening instead of looping.
	const api = useRef({
		providers,
		saveProvider,
		removeProvider,
		setProviderKey,
		signOutProvider,
		reloadModels,
		probeProvider,
	});
	api.current = { providers, saveProvider, removeProvider, setProviderKey, signOutProvider, reloadModels, probeProvider };

	const [snapshot, setSnapshot] = useState<ProviderSnapshot | null>(null);
	const [draft, setDraft] = useState<Draft | null>(null);
	const [touched, setTouched] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [notice, setNotice] = useState<string | null>(null);
	const [needsReload, setNeedsReload] = useState(false);
	const [busy, setBusy] = useState(false);
	const [probe, setProbe] = useState<Probe>({ kind: "idle" });
	const [removing, setRemoving] = useState<ProviderView | null>(null);
	const [signingOut, setSigningOut] = useState<ProviderView | null>(null);
	/** Provider whose key is being replaced inline. */
	const [keyTarget, setKeyTarget] = useState<string | null>(null);
	const [keyValue, setKeyValue] = useState("");

	const reloadTip = useLeadTip("重启 pi，让它重新读取 models.json 和 auth.json");

	useEffect(() => {
		if (!open) return;
		setError(null);
		setNotice(null);
		setNeedsReload(false);
		setDraft(null);
		setProbe({ kind: "idle" });
		setKeyTarget(null);
		void api.current
			.providers()
			.then(setSnapshot)
			.catch((cause: unknown) => setError(messageOf(cause)));
	}, [open]);

	const run = async (action: () => Promise<void>) => {
		setBusy(true);
		setError(null);
		try {
			await action();
		} catch (cause) {
			setError(messageOf(cause));
		} finally {
			setBusy(false);
		}
	};

	/** What a reload takes effect on, and the reason it must wait while a turn runs. */
	const liveSessions = state.workspaces.reduce((total, workspace) => total + workspace.sessions.length, 0);
	const busySessions = state.workspaces.reduce(
		(total, workspace) => total + workspace.sessions.filter((session) => session.busy).length,
		0,
	);
	/** Written but not loaded by the running pi; the console's flag and this panel's agree. */
	const stale = state.configStale || needsReload;
	// One policy for both buttons: a reload restarts pi, which would abort the turn.
	const reloadBlocked = state.running;
	const reloadHint = reloadBlocked ? "当前回合运行中，结束后再重载" : "重启 pi，让它重新读取 models.json 和 auth.json";

	/** The one reload path: the stale bar, the footer button and a save all go through it. */
	const reloadPi = async (done?: string): Promise<void> => {
		await api.current.reloadModels();
		setSnapshot(await api.current.providers());
		setNeedsReload(false);
		setNotice(`${done ?? "pi 已重载"} · ${effectOf(liveSessions, busySessions)}`);
	};

	/**
	 * Applies a config write. pi only reads these files at startup, and a restart would
	 * abort a running turn, so that case waits for the turn to end (`done` names what was
	 * written).
	 */
	const applyChange = async (done: string) => {
		if (state.running) {
			setNeedsReload(true);
			setNotice(`${done}。当前回合运行中，回合结束后自动重载 pi。`);
			return;
		}
		try {
			await reloadPi(done);
		} catch (cause) {
			setNeedsReload(true);
			setNotice(`${done}。`);
			setError(`重载失败：${messageOf(cause)}`);
		}
	};

	const reload = () => run(() => reloadPi());

	const save = () => {
		if (draft === null) return;
		setTouched(true);
		if (Object.keys(problemsOf(draft)).length > 0) return;
		void run(async () => {
			setSnapshot(await api.current.saveProvider(toInput(draft)));
			setDraft({ ...draft, apiKey: "", apiKeyTouched: false, existing: true });
			setProbe({ kind: "idle" });
			await applyChange("已写入 models.json");
		});
	};

	const drop = () =>
		run(async () => {
			if (removing === null) return;
			setSnapshot(await api.current.removeProvider(removing.id));
			setDraft((current) => (current?.id === removing.id ? null : current));
			setRemoving(null);
			await applyChange(`已移除供应商 ${removing.id}`);
		});

	const writeKey = (provider: string, key: string) =>
		run(async () => {
			if (provider.trim().length === 0) throw new Error("先选一个供应商");
			setSnapshot(await api.current.setProviderKey(provider.trim(), key));
			setKeyTarget(null);
			setKeyValue("");
			await applyChange(`已保存 ${provider.trim()} 的密钥`);
		});

	const clearKey = (provider: string) =>
		run(async () => {
			setSnapshot(await api.current.setProviderKey(provider, null));
			await applyChange(`已移除 ${provider} 的密钥`);
		});

	const signOut = () =>
		run(async () => {
			if (signingOut === null) return;
			setSnapshot(await api.current.signOutProvider(signingOut.id));
			setSigningOut(null);
			await applyChange(`已注销 ${signingOut.name ?? signingOut.id} 的账号`);
		});

	const checkEndpoint = () => {
		if (draft === null || !draft.existing) return;
		setProbe({ kind: "busy" });
		void api.current
			.probeProvider(draft.id)
			.then((result) => setProbe({ kind: "done", result }))
			.catch((cause: unknown) =>
				setProbe({ kind: "done", result: { ok: false, detail: messageOf(cause), ms: 0 } }),
			);
	};

	const edit = (provider: ProviderView) => {
		if (!provider.fromConfig) return;
		setDraft(draftFrom(provider));
		// An existing provider is already valid; no need to flag anything until it is edited.
		setTouched(false);
		setProbe({ kind: "idle" });
	};

	const addProvider = () => {
		setDraft({ ...EMPTY_DRAFT, models: [{ ...EMPTY_MODEL, contextWindow: "128000" }] });
		setTouched(false);
		setProbe({ kind: "idle" });
	};

	/** The inline key box: opening one clears the text another row may have left behind. */
	const startKey = (id: string) => {
		setKeyTarget(id);
		setKeyValue("");
	};
	const cancelKey = () => {
		setKeyTarget(null);
		setKeyValue("");
	};

	const patch = (changes: Partial<Draft>) =>
		setDraft((current) => (current === null ? current : { ...current, ...changes }));
	const patchModel = (index: number, changes: Partial<ModelDraft>) =>
		setDraft((current) =>
			current === null
				? current
				: {
						...current,
						models: current.models.map((model, at) => (at === index ? { ...model, ...changes } : model)),
					},
		);
	const patchOverride = (index: number, changes: Partial<OverrideDraft>) =>
		setDraft((current) =>
			current === null
				? current
				: {
						...current,
						modelOverrides: current.modelOverrides.map((override, at) =>
							at === index ? { ...override, ...changes } : override,
						),
					},
		);

	// An empty form is not an error yet: hints appear once a field was touched or 保存 was pressed.
	const problems = draft === null || !touched ? {} : problemsOf(draft);

	const panelBody = (
		<div className={styles.panel} data-embedded={embedded ? "true" : undefined}>
			{/* Written to disk, not yet loaded: a state, so it survives closing the panel. */}
			{stale ? (
				<div className={styles.staleBar} role="status">
					<span className={styles.staleTag}>配置待生效</span>
					<span className={styles.staleText}>
						{reloadBlocked ? "回合运行中，结束后再重载 pi（现在重载会丢弃未完成的输出）" : "pi 还在用旧配置"}
					</span>
					<button
						type="button"
						className={styles.staleAction}
						disabled={busy || reloadBlocked}
						title={reloadHint}
						onClick={() => void reload()}
					>
						现在重载
					</button>
				</div>
			) : null}

			{error !== null ? (
				<div className={styles.error}>
					<span>{error}</span>
					<button type="button" onClick={() => setError(null)} aria-label="关闭错误">
						<SvgIcon name="close" size={12} />
					</button>
				</div>
			) : null}

			{notice !== null ? (
				<div className={styles.notice}>
					<span>{notice}</span>
					<button type="button" onClick={() => setNotice(null)} aria-label="关闭提示">
						<SvgIcon name="close" size={12} />
					</button>
				</div>
			) : null}

			<ProviderList
				providers={snapshot?.providers ?? []}
				loading={snapshot === null}
				activeId={draft?.id ?? null}
				busy={busy}
				keyTarget={keyTarget}
				keyValue={keyValue}
				onAdd={addProvider}
				onEdit={edit}
				onRemove={setRemoving}
				onSignOut={setSigningOut}
				onStartKey={startKey}
				onKeyValue={setKeyValue}
				onCommitKey={(provider, key) => void writeKey(provider, key)}
				onCancelKey={cancelKey}
				onClearKey={(provider) => void clearKey(provider)}
			/>

			{draft === null ? null : (
				<ProviderEditor
					draft={draft}
					problems={problems}
					busy={busy}
					probe={probe}
					catalog={snapshot?.catalog ?? []}
					onPatch={patch}
					onPatchModel={patchModel}
					onPatchOverride={patchOverride}
					onSave={save}
					onCancel={() => setDraft(null)}
					onProbe={checkEndpoint}
				/>
			)}

			<div className={styles.files}>
				<button
					type="button"
					className={styles.textButton}
					onClick={() => void reload()}
					disabled={busy || reloadBlocked}
					title={reloadHint}
					{...reloadTip}
				>
					重新读取配置
				</button>
				<span className={editorStyles.fieldHint}>
					{reloadBlocked
						? "当前回合运行中，结束后再重载；现在重载会中止回合。"
						: "与「现在重载」是同一个动作：重启 pi，重新读取两个配置文件。"}
				</span>
				<details className={styles.pathsBox}>
					<summary className={styles.filesSummary}>本地配置文件</summary>
					<div className={styles.paths}>
						<span>
							<code>{snapshot?.modelsFile ?? "--"}</code> 供应商与模型
						</span>
						<span>
							<code>{snapshot?.authFile ?? "--"}</code> 密钥与登录态
						</span>
					</div>
					<span className={editorStyles.fieldHint}>写入按 0600 权限原子替换；密钥不会回传到浏览器。</span>
				</details>
			</div>
		</div>
	);

	return (
		<>
			{/* Embedded, the panel is a section of the settings dialog and owns no frame. */}
			{embedded ? (
				panelBody
			) : (
				<BlueprintModal
					open={open}
					onClose={onClose}
					title="供应商与模型"
					codeTag="PROVIDERS"
					maxWidth={720}
					minHeight={440}
				>
					{panelBody}
				</BlueprintModal>
			)}

			<BlueprintConfirmModal
				open={removing !== null}
				title="移除供应商"
				message="从 models.json 中删除这个供应商。磁盘上的会话和历史不受影响。"
				targetDetail={removing?.id ?? ""}
				confirmLabel="移除"
				onConfirm={() => void drop()}
				onCancel={() => setRemoving(null)}
			/>

			<BlueprintConfirmModal
				open={signingOut !== null}
				title="注销账号"
				message="删除 auth.json 里这个供应商的登录凭据。环境变量和 models.json 不受影响。"
				targetDetail={signingOut?.name ?? signingOut?.id ?? ""}
				confirmLabel="注销"
				onConfirm={() => void signOut()}
				onCancel={() => setSigningOut(null)}
			/>
		</>
	);
}
