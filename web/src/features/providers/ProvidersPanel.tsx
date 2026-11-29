/**
 * Provider settings: one list of every provider pi can use, the models each one
 * declares and where its credential comes from.
 *
 * Keys travel one way: they are written to disk and never sent back, so a stored key
 * shows as text and can only be replaced or removed.
 */

import { useEffect, useRef, useState } from "react";
import type {
	CredentialSource,
	ProviderInput,
	ProviderProbe,
	ProviderSnapshot,
	ProviderView,
} from "../../api/types.ts";
import {
	BlueprintConfirmModal,
	BlueprintModal,
	Combobox,
	type ComboboxOption,
	SvgIcon,
	useLeadTip,
} from "../../primitives/index.ts";
import { useConsole } from "../../state/console-store.tsx";
import styles from "./ProvidersPanel.module.css";

const API_PRESETS = [
	"openai-completions",
	"openai-responses",
	"anthropic-messages",
	"google-generative-ai",
	"azure-openai-responses",
	"mistral-conversations",
];

interface ModelDraft {
	id: string;
	name: string;
	contextWindow: string;
	reasoning: boolean;
	image: boolean;
}

interface Draft {
	id: string;
	name: string;
	baseUrl: string;
	api: string;
	apiKey: string;
	/** True once the user typed a key; otherwise the stored key is kept. */
	apiKeyTouched: boolean;
	models: ModelDraft[];
	/** True when an entry with this id already exists in `models.json`. */
	existing: boolean;
}

type Probe = { kind: "idle" } | { kind: "busy" } | { kind: "done"; result: ProviderProbe };

/** What a reload of pi takes effect on: every session holding a process, busy ones later. */
function effectOf(live: number, busy: number): string {
	if (live === 0) return "当前没有正在运行的会话，下次启动 pi 时会读到新配置";
	if (busy === 0) return `已对 ${live} 个会话生效`;
	return `已对 ${live} 个会话生效（${busy} 个将在回合结束后重载）`;
}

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

interface Problems {
	id?: string;
	baseUrl?: string;
	api?: string;
	models?: string;
}

/** Same rule the bridge enforces, so a bad id is caught before the request. */
const PROVIDER_ID = /^[a-z0-9][a-z0-9._-]*$/i;

const EMPTY_MODEL: ModelDraft = { id: "", name: "", contextWindow: "", reasoning: false, image: false };

const EMPTY_DRAFT: Draft = {
	id: "",
	name: "",
	baseUrl: "",
	api: "openai-completions",
	apiKey: "",
	apiKeyTouched: false,
	models: [{ ...EMPTY_MODEL, contextWindow: "128000" }],
	existing: false,
};

function draftFrom(provider: ProviderView): Draft {
	return {
		id: provider.id,
		name: provider.name ?? "",
		baseUrl: provider.baseUrl ?? "",
		api: provider.api ?? "openai-completions",
		apiKey: "",
		apiKeyTouched: false,
		models:
			provider.models.length > 0
				? provider.models.map((model) => ({
						id: model.id,
						name: model.name ?? "",
						contextWindow: model.contextWindow === undefined ? "" : String(model.contextWindow),
						reasoning: model.reasoning === true,
						image: model.image === true,
					}))
				: [{ ...EMPTY_MODEL, contextWindow: "128000" }],
		existing: true,
	};
}

function toInput(draft: Draft): ProviderInput {
	return {
		id: draft.id.trim(),
		...(draft.name.trim().length > 0 ? { name: draft.name.trim() } : {}),
		baseUrl: draft.baseUrl.trim(),
		api: draft.api.trim(),
		...(draft.apiKeyTouched ? { apiKey: draft.apiKey.trim() } : {}),
		models: draft.models
			.filter((model) => model.id.trim().length > 0)
			.map((model) => {
				const contextWindow = Number.parseInt(model.contextWindow, 10);
				return {
					id: model.id.trim(),
					...(model.name.trim().length > 0 ? { name: model.name.trim() } : {}),
					...(Number.isFinite(contextWindow) && contextWindow > 0 ? { contextWindow } : {}),
					...(model.reasoning ? { reasoning: true } : {}),
					...(model.image ? { image: true } : {}),
				};
			}),
	};
}

/** What blocks a save; empty means the draft can be sent. */
function problemsOf(draft: Draft): Problems {
	const problems: Problems = {};
	const id = draft.id.trim();
	if (id.length === 0) problems.id = "必填";
	// The bridge keys `providers` by this id, so it has to survive as one path-free word.
	else if (!PROVIDER_ID.test(id)) problems.id = "只能用字母、数字和 . _ -";

	const baseUrl = draft.baseUrl.trim();
	if (baseUrl.length === 0) problems.baseUrl = "必填";
	else if (!/^https?:\/\//i.test(baseUrl)) problems.baseUrl = "需要以 http:// 或 https:// 开头";
	if (draft.api.trim().length === 0) problems.api = "必填";

	const ids = draft.models.map((model) => model.id.trim()).filter((id) => id.length > 0);
	if (ids.length === 0) problems.models = "至少填一个模型 id";
	else if (new Set(ids).size !== ids.length) problems.models = "有重复的模型 id";
	return problems;
}

/** The model names, how many there are, and the largest context window pi would use. */
function describeModels(models: ProviderView["models"]): string {
	const names = models.map((model) => model.name ?? model.id);
	const listed = names.slice(0, 2).join(" · ");
	const more = names.length > 2 ? ` 等 ${names.length} 个` : "";
	const largest = Math.max(...models.map((model) => model.contextWindow ?? 0));
	const window = largest > 0 ? ` · 最大 ${Math.round(largest / 1000)}k 上下文` : "";
	return `${listed}${more}${window}`;
}

/** One line naming where the credential comes from, never its value. */
function credentialLine(provider: ProviderView): string {
	if (provider.oauthCredential) return "账号已登录 · auth.json";
	if (provider.credential === "config") return "密钥 · models.json";
	if (provider.credential === "auth") return "密钥 · auth.json";
	if (provider.credential === "env") {
		return `密钥 · 环境变量 ${provider.env.join(" / ") || "（未命名）"}`;
	}
	return provider.oauth ? "未配置密钥，可粘贴密钥或用 pi auth login 登录" : "未配置密钥";
}

/** True when the row has to say something the user must act on. */
function needsAttention(credential: CredentialSource): boolean {
	return credential === null;
}

function messageOf(cause: unknown): string {
	return cause instanceof Error ? cause.message : String(cause);
}

export function ProvidersPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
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
	const checkTip = useLeadTip("只验证地址与密钥能读到模型列表");
	const addTip = useLeadTip("接入一个 OpenAI 兼容端点，或给内置供应商填 baseUrl");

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

	// An empty form is not an error yet: hints appear once a field was touched or 保存 was pressed.
	const problems = draft === null || !touched ? {} : problemsOf(draft);
	const rows = snapshot?.providers ?? [];
	const catalog = snapshot?.catalog ?? [];
	const catalogOptions: ComboboxOption[] = catalog.map((entry) => ({
		value: entry.id,
		label: entry.name,
		meta: entry.id,
		badge: entry.credential === null ? "未配置" : entry.oauthCredential ? "账号登录" : "已配置",
		...(entry.credential !== null ? { badgeState: "on" as const } : {}),
	}));
	const apiOptions: ComboboxOption[] = API_PRESETS.map((preset) => ({ value: preset, label: preset }));

	const keyEditor = (provider: ProviderView) =>
		keyTarget === provider.id ? (
			<div className={styles.keyEditor}>
				<input
					type="password"
					autoComplete="off"
					autoFocus
					aria-label={`${provider.id} 的 API 密钥`}
					placeholder="粘贴 API 密钥，或写 $ENV_VAR"
					value={keyValue}
					onChange={(event) => setKeyValue(event.target.value)}
					onKeyDown={(event) => {
						if (event.key === "Enter" && keyValue.trim().length > 0) void writeKey(provider.id, keyValue.trim());
						else if (event.key === "Escape") {
							setKeyTarget(null);
							setKeyValue("");
						}
					}}
				/>
				<button
					type="button"
					className={styles.textButton}
					disabled={busy || keyValue.trim().length === 0}
					onClick={() => void writeKey(provider.id, keyValue.trim())}
				>
					保存密钥
				</button>
				<button
					type="button"
					className={styles.textButton}
					onClick={() => {
						setKeyTarget(null);
						setKeyValue("");
					}}
				>
					取消
				</button>
			</div>
		) : null;

	return (
		<>
			<BlueprintModal
				open={open}
				onClose={onClose}
				title="供应商与模型"
				codeTag="PROVIDERS"
				maxWidth={720}
				minHeight={440}
			>
				<div className={styles.panel}>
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
								<SvgIcon name="close" size={10} />
							</button>
						</div>
					) : null}

					{notice !== null ? (
						<div className={styles.notice}>
							<span>{notice}</span>
							<button type="button" onClick={() => setNotice(null)} aria-label="关闭提示">
								<SvgIcon name="close" size={10} />
							</button>
						</div>
					) : null}

					<section className={styles.section}>
						<div className={styles.sectionHead}>
							<span className={styles.sectionTitle}>
								供应商
								<span className={styles.sectionCount}>{rows.length}</span>
							</span>
							<span className={styles.sectionHint}>内置的和自定义的都在这里</span>
							<button type="button" className={styles.actionButton} onClick={addProvider} {...addTip}>
								<SvgIcon name="plus" size={11} />
								添加供应商
							</button>
						</div>

						{rows.length === 0 ? (
							<p className={styles.empty}>
								还没有配置任何供应商。点「添加供应商」填一个 baseUrl 和模型 id，就能接入任何 OpenAI
								兼容端点；pi 内置的供应商只要粘一把密钥，不用新建。
							</p>
						) : (
							<div className={styles.list}>
								{rows.map((provider) => {
									const attention = needsAttention(provider.credential);
									return (
										<div
											key={provider.id}
											className={styles.row}
											data-active={draft?.id === provider.id ? "true" : "false"}
										>
											<div className={styles.rowMain}>
												<span className={styles.rowTitle}>
													<span className={styles.rowName}>{provider.name ?? provider.id}</span>
													{/* No name means the id is already the title. */}
													{provider.name === undefined ? null : (
														<span className={styles.rowId}>{provider.id}</span>
													)}
												</span>
												<span className={styles.rowMeta}>
													{provider.models.length === 0
														? "使用 pi 内置的模型定义"
														: describeModels(provider.models)}
												</span>
												<span className={styles.rowMeta} data-warn={attention ? "true" : "false"}>
													{credentialLine(provider)}
												</span>
												{/* A missing key already explains why nothing loaded, so only say it once. */}
												{!attention && provider.fromConfig && provider.liveModels === 0 ? (
													<span className={styles.rowMeta} data-warn="true">
														pi 没有加载它，配置可能有误
													</span>
												) : null}
												{keyEditor(provider)}
											</div>

											<div className={styles.rowActions}>
												{provider.fromConfig ? (
													<button type="button" className={styles.textButton} onClick={() => edit(provider)}>
														编辑
													</button>
												) : null}
												{provider.oauthCredential ? (
													<button
														type="button"
														className={styles.textButton}
														onClick={() => setSigningOut(provider)}
													>
														注销账号
													</button>
												) : null}
												{provider.credential !== "env" && !provider.oauthCredential ? (
													<button
														type="button"
														className={styles.textButton}
														onClick={() => {
															setKeyTarget(provider.id);
															setKeyValue("");
														}}
													>
														{provider.credential === null ? "设置密钥" : "更新密钥"}
													</button>
												) : null}
												{provider.credential === "auth" && !provider.oauthCredential ? (
													<button
														type="button"
														className={styles.textButton}
														disabled={busy}
														onClick={() => void clearKey(provider.id)}
													>
														移除密钥
													</button>
												) : null}
												{provider.fromConfig ? (
													<button
														type="button"
														className={styles.iconButton}
														aria-label={`移除 ${provider.id}`}
														onClick={() => setRemoving(provider)}
													>
														<SvgIcon name="trash" size={11} />
													</button>
												) : null}
											</div>
										</div>
									);
								})}
							</div>
						)}
					</section>

					{draft !== null ? (
						<section className={styles.section} data-editing="true">
							<div className={styles.sectionHead}>
								<span className={styles.sectionTitle}>
									{draft.existing ? `编辑 ${draft.id}` : "接入新供应商"}
								</span>
								<div className={styles.sectionActions}>
									{draft.existing ? (
										<button
											type="button"
											className={styles.textButton}
											onClick={checkEndpoint}
											disabled={busy || probe.kind === "busy"}
											{...checkTip}
										>
											检查端点
										</button>
									) : null}
									<button type="button" className={styles.textButton} onClick={() => setDraft(null)}>
										取消
									</button>
									<button
										type="button"
										className={styles.actionButton}
										data-primary="true"
										onClick={save}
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
							<span className={styles.probeNote}>
								只验证地址与密钥能读到模型列表，不验证能否完成一次对话。
							</span>

							<div className={styles.grid}>
								<label className={styles.field}>
									<span>供应商 id</span>
									{draft.existing ? (
										<input value={draft.id} readOnly />
									) : (
										<Combobox
											value={draft.id}
											options={catalogOptions}
											onChange={(id) => patch({ id })}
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
										onChange={(event) => patch({ name: event.target.value })}
									/>
								</label>
								<label className={`${styles.field} ${styles.wide}`}>
									<span>baseUrl</span>
									<input
										value={draft.baseUrl}
										placeholder="https://api.example.com/v1"
										data-invalid={problems.baseUrl === undefined ? "false" : "true"}
										onChange={(event) => patch({ baseUrl: event.target.value })}
									/>
									{problems.baseUrl ? <span className={styles.fieldError}>{problems.baseUrl}</span> : null}
								</label>
								<label className={styles.field}>
									<span>api（请求格式）</span>
									<Combobox
										value={draft.api}
										options={apiOptions}
										onChange={(api) => patch({ api })}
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
										onChange={(event) => patch({ apiKey: event.target.value, apiKeyTouched: true })}
									/>
								</label>
							</div>

							<div className={styles.models}>
								<div className={styles.modelsHead}>
									<span className={styles.sectionTitle}>模型</span>
									<button
										type="button"
										className={styles.textButton}
										onClick={() =>
											patch({
												models: [
													...draft.models,
													{ id: "", name: "", contextWindow: "128000", reasoning: false, image: false },
												],
											})
										}
									>
										+ 添加一行
									</button>
								</div>
								{draft.models.map((model, index) => (
									<div key={index} className={styles.modelRow}>
										<input
											value={model.id}
											placeholder="模型 id（请求里发送的名字）"
											onChange={(event) => patchModel(index, { id: event.target.value })}
										/>
										<input
											value={model.name}
											placeholder="显示名（可选）"
											onChange={(event) => patchModel(index, { name: event.target.value })}
										/>
										<div className={styles.modelMeta}>
											<label className={styles.ctxField}>
												<span>上下文</span>
												<input
													value={model.contextWindow}
													placeholder="128000"
													inputMode="numeric"
													onChange={(event) => patchModel(index, { contextWindow: event.target.value })}
												/>
											</label>
											<label className={styles.check}>
												<input
													type="checkbox"
													checked={model.reasoning}
													onChange={(event) => patchModel(index, { reasoning: event.target.checked })}
												/>
												<span>推理</span>
											</label>
											<label className={styles.check}>
												<input
													type="checkbox"
													checked={model.image}
													onChange={(event) => patchModel(index, { image: event.target.checked })}
												/>
												<span>图片</span>
											</label>
											<button
												type="button"
												className={styles.iconButton}
												aria-label="删除这一行模型"
												disabled={draft.models.length === 1}
												onClick={() => patch({ models: draft.models.filter((_, at) => at !== index) })}
											>
												<SvgIcon name="close" size={10} />
											</button>
										</div>
									</div>
								))}
								{problems.models ? <span className={styles.fieldError}>{problems.models}</span> : null}
							</div>
						</section>
					) : null}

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
						<span className={styles.fieldHint}>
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
							<span className={styles.fieldHint}>写入按 0600 权限原子替换；密钥不会回传到浏览器。</span>
						</details>
					</div>
				</div>
			</BlueprintModal>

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
