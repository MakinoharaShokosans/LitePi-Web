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
	ModelCostInput,
	ModelOverrideInput,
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

/** The four prices the panel edits, in USD per million tokens; a blank box unset one. */
type CostKey = "input" | "output" | "cacheRead" | "cacheWrite";

const COST_FIELDS: { key: CostKey; label: string }[] = [
	{ key: "input", label: "输入" },
	{ key: "output", label: "输出" },
	{ key: "cacheRead", label: "缓存读" },
	{ key: "cacheWrite", label: "缓存写" },
];

type CostDraft = Record<CostKey, string>;

const EMPTY_COST: CostDraft = { input: "", output: "", cacheRead: "", cacheWrite: "" };

interface HeaderDraft {
	name: string;
	/** Empty keeps the stored value: a header value may hold a key and never comes back. */
	value: string;
}

interface ModelDraft {
	id: string;
	name: string;
	contextWindow: string;
	reasoning: boolean;
	image: boolean;
	cost: CostDraft;
	/** JSON as typed; empty keeps whatever the file already holds. */
	samplingParams: string;
}

interface OverrideDraft {
	id: string;
	/** True when the file already has it, so the id is its key and cannot be renamed. */
	existing: boolean;
	/** Dotted names the file already sets, shown because their values stay on disk. */
	fields: string[];
	name: string;
	/** "" keeps the file's value; the other two write a boolean. */
	reasoning: "" | "true" | "false";
	contextWindow: string;
	maxTokens: string;
	cost: CostDraft;
	samplingParams: string;
	thinkingLevelMap: string;
}

interface Draft {
	id: string;
	name: string;
	baseUrl: string;
	api: string;
	apiKey: string;
	/** True once the user typed a key; otherwise the stored key is kept. */
	apiKeyTouched: boolean;
	headers: HeaderDraft[];
	/** compat as typed JSON; empty means the file keeps what it has. */
	compat: string;
	authHeader: boolean;
	/** "" is no account flow; the file's own value is never reported, so it is only added. */
	oauth: "" | "radius";
	models: ModelDraft[];
	modelOverrides: OverrideDraft[];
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
	headers?: string;
	modelCost?: string;
	overrideCost?: string;
	overrides?: string;
	/** Parse errors of the JSON boxes, keyed by the box they belong to. */
	json?: Record<string, string>;
}

/** Same rule the bridge enforces, so a bad id is caught before the request. */
const PROVIDER_ID = /^[a-z0-9][a-z0-9._-]*$/i;

/** Same rule the bridge enforces, so a bad header name is caught before the request. */
const HEADER_NAME = /^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/;

const PRICE_ERROR = "价格要填非负数字（$ / 百万 tokens）";

const EMPTY_MODEL: ModelDraft = {
	id: "",
	name: "",
	contextWindow: "",
	reasoning: false,
	image: false,
	cost: { ...EMPTY_COST },
	samplingParams: "",
};

const EMPTY_OVERRIDE: OverrideDraft = {
	id: "",
	existing: false,
	fields: [],
	name: "",
	reasoning: "",
	contextWindow: "",
	maxTokens: "",
	cost: { ...EMPTY_COST },
	samplingParams: "",
	thinkingLevelMap: "",
};

const EMPTY_DRAFT: Draft = {
	id: "",
	name: "",
	baseUrl: "",
	api: "openai-completions",
	apiKey: "",
	apiKeyTouched: false,
	headers: [],
	compat: "",
	authHeader: false,
	oauth: "",
	models: [{ ...EMPTY_MODEL, contextWindow: "128000" }],
	modelOverrides: [],
	existing: false,
};

function costDraft(cost?: ModelCostInput): CostDraft {
	const draft = { ...EMPTY_COST };
	for (const { key } of COST_FIELDS) {
		const amount = cost?.[key];
		if (amount !== undefined) draft[key] = String(amount);
	}
	return draft;
}

function draftFrom(provider: ProviderView): Draft {
	return {
		id: provider.id,
		name: provider.name ?? "",
		baseUrl: provider.baseUrl ?? "",
		api: provider.api ?? "openai-completions",
		apiKey: "",
		apiKeyTouched: false,
		// Names only: a stored value is never shown, so a blank box means "keep it".
		headers: (provider.headers ?? []).map((name) => ({ name, value: "" })),
		compat: "",
		authHeader: provider.authHeader === true,
		oauth: "",
		models:
			provider.models.length > 0
				? provider.models.map((model) => ({
						id: model.id,
						name: model.name ?? "",
						contextWindow: model.contextWindow === undefined ? "" : String(model.contextWindow),
						reasoning: model.reasoning === true,
						image: model.image === true,
						cost: costDraft(model.cost),
						samplingParams: "",
					}))
				: [{ ...EMPTY_MODEL, contextWindow: "128000", cost: { ...EMPTY_COST } }],
		modelOverrides: (provider.modelOverrides ?? []).map((entry) => ({
			...EMPTY_OVERRIDE,
			cost: { ...EMPTY_COST },
			id: entry.id,
			existing: true,
			fields: entry.fields,
		})),
		existing: true,
	};
}

type ParsedObject = { ok: true; value?: Record<string, unknown> } | { ok: false; message: string };

/** A JSON box: empty means "not set", so the field is not sent and the file keeps its value. */
function parseObjectText(text: string): ParsedObject {
	if (text.trim().length === 0) return { ok: true };
	let parsed: unknown;
	try {
		parsed = JSON.parse(text);
	} catch (cause) {
		return { ok: false, message: messageOf(cause) };
	}
	if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
		return { ok: false, message: "需要一个 JSON 对象" };
	}
	return { ok: true, value: parsed as Record<string, unknown> };
}

/** A price box: `undefined` is unset, `null` is not a number; the bridge decides the rest. */
function amountOf(text: string): number | undefined | null {
	if (text.trim().length === 0) return undefined;
	const amount = Number(text);
	return Number.isFinite(amount) && amount >= 0 ? amount : null;
}

/** The prices the draft names; a blank box is left out of the request, which unset it. */
function costOf(cost: CostDraft): ModelCostInput {
	const amounts: ModelCostInput = {};
	for (const { key } of COST_FIELDS) {
		const amount = amountOf(cost[key]);
		if (typeof amount === "number") amounts[key] = amount;
	}
	return amounts;
}

function badPrice(cost: CostDraft): boolean {
	return COST_FIELDS.some(({ key }) => amountOf(cost[key]) === null);
}

function toInput(draft: Draft): ProviderInput {
	const compat = parseObjectText(draft.compat);
	const headers: Record<string, string> = {};
	for (const header of draft.headers) {
		const name = header.name.trim();
		// A blank value keeps the stored one, which the browser was never shown.
		if (name.length > 0) headers[name] = header.value;
	}
	return {
		id: draft.id.trim(),
		...(draft.name.trim().length > 0 ? { name: draft.name.trim() } : {}),
		baseUrl: draft.baseUrl.trim(),
		api: draft.api.trim(),
		...(draft.apiKeyTouched ? { apiKey: draft.apiKey.trim() } : {}),
		headers,
		...(compat.ok && compat.value !== undefined ? { compat: compat.value } : {}),
		...(draft.authHeader ? { authHeader: true } : {}),
		...(draft.oauth === "radius" ? { oauth: "radius" as const } : {}),
		models: draft.models
			.filter((model) => model.id.trim().length > 0)
			.map((model) => {
				const contextWindow = Number.parseInt(model.contextWindow, 10);
				const samplingParams = parseObjectText(model.samplingParams);
				return {
					id: model.id.trim(),
					...(model.name.trim().length > 0 ? { name: model.name.trim() } : {}),
					...(Number.isFinite(contextWindow) && contextWindow > 0 ? { contextWindow } : {}),
					...(model.reasoning ? { reasoning: true } : {}),
					...(model.image ? { image: true } : {}),
					cost: costOf(model.cost),
					...(samplingParams.ok && samplingParams.value !== undefined
						? { samplingParams: samplingParams.value }
						: {}),
				};
			}),
		modelOverrides: draft.modelOverrides.flatMap((override) => {
			const input = overrideOf(override);
			return input === undefined ? [] : [input];
		}),
	};
}

/** One override row as a request; a row with no id yet is just a row being typed. */
function overrideOf(override: OverrideDraft): ModelOverrideInput | undefined {
	const id = override.id.trim();
	if (id.length === 0) return undefined;
	const name = override.name.trim();
	const contextWindow = Number.parseInt(override.contextWindow, 10);
	const maxTokens = Number.parseInt(override.maxTokens, 10);
	const cost = costOf(override.cost);
	const samplingParams = parseObjectText(override.samplingParams);
	const thinkingLevelMap = parseObjectText(override.thinkingLevelMap);
	return {
		id,
		...(name.length > 0 ? { name } : {}),
		...(override.reasoning === "" ? {} : { reasoning: override.reasoning === "true" }),
		...(Number.isFinite(contextWindow) && contextWindow > 0 ? { contextWindow } : {}),
		...(Number.isFinite(maxTokens) && maxTokens > 0 ? { maxTokens } : {}),
		...(Object.keys(cost).length > 0 ? { cost } : {}),
		...(samplingParams.ok && samplingParams.value !== undefined
			? { samplingParams: samplingParams.value }
			: {}),
		...(thinkingLevelMap.ok && thinkingLevelMap.value !== undefined
			? { thinkingLevelMap: thinkingLevelMap.value as Record<string, string | null> }
			: {}),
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

	const ids = draft.models.map((model) => model.id.trim()).filter((modelId) => modelId.length > 0);
	if (ids.length === 0) problems.models = "至少填一个模型 id";
	else if (new Set(ids).size !== ids.length) problems.models = "有重复的模型 id";
	if (draft.models.some((model) => badPrice(model.cost))) problems.modelCost = PRICE_ERROR;

	const names = draft.headers.map((header) => header.name.trim()).filter((name) => name.length > 0);
	const unusable = names.find((name) => !HEADER_NAME.test(name));
	if (unusable !== undefined) problems.headers = `「${unusable}」不是合法的请求头名称`;
	else if (new Set(names).size !== names.length) problems.headers = "有重复的请求头名称";

	const overrideIds = draft.modelOverrides.map((override) => override.id.trim()).filter((name) => name.length > 0);
	if (new Set(overrideIds).size !== overrideIds.length) problems.overrides = "有重复的模型 id";
	if (draft.modelOverrides.some((override) => badPrice(override.cost))) problems.overrideCost = PRICE_ERROR;

	// A textarea that does not parse cannot be sent: the bridge would refuse the whole save.
	const json: Record<string, string> = {};
	const compat = parseObjectText(draft.compat);
	if (!compat.ok) json.compat = compat.message;
	draft.models.forEach((model, index) => {
		const parsed = parseObjectText(model.samplingParams);
		if (!parsed.ok) json[`model.${index}.samplingParams`] = parsed.message;
	});
	draft.modelOverrides.forEach((override, index) => {
		for (const key of ["samplingParams", "thinkingLevelMap"] as const) {
			const parsed = parseObjectText(override[key]);
			if (!parsed.ok) json[`override.${index}.${key}`] = parsed.message;
		}
	});
	if (Object.keys(json).length > 0) problems.json = json;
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
	/** A JSON box: red border and the parser's message while the text does not parse. */
	const jsonField = (
		label: string,
		text: string,
		onChange: (text: string) => void,
		error: string | undefined,
		placeholder?: string,
	) => (
		<label className={`${styles.field} ${styles.wide}`}>
			<span>{label}</span>
			<textarea
				rows={2}
				value={text}
				placeholder={placeholder}
				data-invalid={error === undefined ? "false" : "true"}
				onChange={(event) => onChange(event.target.value)}
			/>
			{error === undefined ? null : <span className={styles.fieldError}>{error}</span>}
		</label>
	);
	/** The four prices, in the order the bridge and pi name them. */
	const costFields = (cost: CostDraft, onChange: (cost: CostDraft) => void) =>
		COST_FIELDS.map(({ key, label }) => (
			<label key={key} className={styles.numField}>
				<span>{label}</span>
				<input
					value={cost[key]}
					placeholder="未设置"
					inputMode="decimal"
					onChange={(event) => onChange({ ...cost, [key]: event.target.value })}
				/>
			</label>
		));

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

							{/* 高级: the provider fields most endpoints never need, so they stay below the fold. */}
							<div className={styles.models}>
								<div className={styles.modelsHead}>
									<span className={styles.sectionTitle}>高级</span>
									<button
										type="button"
										className={styles.textButton}
										onClick={() => patch({ headers: [...draft.headers, { name: "", value: "" }] })}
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
												patch({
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
												patch({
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
											onClick={() => patch({ headers: draft.headers.filter((_, at) => at !== index) })}
										>
											<SvgIcon name="close" size={10} />
										</button>
									</div>
								))}
								{problems.headers ? <span className={styles.fieldError}>{problems.headers}</span> : null}
								{jsonField(
									"compat（JSON，留空表示不改动）",
									draft.compat,
									(compat) => patch({ compat }),
									problems.json?.compat,
									'{"supportsDeveloperRole": false}',
								)}
								<div className={styles.grid}>
									<label className={styles.field}>
										<span>登录方式</span>
										<select
											value={draft.oauth}
											onChange={(event) =>
												patch({ oauth: event.target.value === "radius" ? "radius" : "" })
											}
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
											onChange={(event) => patch({ authHeader: event.target.checked })}
										/>
										<span>authHeader（密钥以 Authorization: Bearer 发送）</span>
									</label>
								</div>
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
													{ ...EMPTY_MODEL, contextWindow: "128000", cost: { ...EMPTY_COST } },
												],
											})
										}
									>
										+ 添加一行
									</button>
									</div>
									<span className={styles.fieldHint}>
										价格按 $ / 百万 tokens 填，留空就是不写这一项。
									</span>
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
										<div className={styles.modelMeta}>
											{costFields(model.cost, (cost) => patchModel(index, { cost }))}
										</div>
										{jsonField(
											"samplingParams（JSON，OpenAI 兼容端点用）",
											model.samplingParams,
											(samplingParams) => patchModel(index, { samplingParams }),
											problems.json?.[`model.${index}.samplingParams`],
											'{"temperature": 0.2}',
										)}
									</div>
								))}
								{problems.models ? <span className={styles.fieldError}>{problems.models}</span> : null}
								{problems.modelCost ? <span className={styles.fieldError}>{problems.modelCost}</span> : null}
							</div>

							{/* 模型覆盖: field-wise changes to models pi already ships, keyed by their id. */}
							<div className={styles.models}>
								<div className={styles.modelsHead}>
									<span className={styles.sectionTitle}>模型覆盖</span>
									<button
										type="button"
										className={styles.textButton}
										onClick={() =>
											patch({
												modelOverrides: [
													...draft.modelOverrides,
													{ ...EMPTY_OVERRIDE, cost: { ...EMPTY_COST } },
												],
											})
										}
									>
										+ 添加覆盖
									</button>
								</div>
								<span className={styles.fieldHint}>
									只改 pi 已内置模型的个别字段：价格按 $ / 百万 tokens，留空不改；cost 按数字、
									thinkingLevelMap 按档位合并，没填的保持文件里的值。
								</span>
								{draft.modelOverrides.map((override, index) => (
									<div key={index} className={styles.overrideRow}>
										<input
											value={override.id}
											readOnly={override.existing}
											placeholder="模型 id，例如 claude-sonnet-5"
											onChange={(event) => patchOverride(index, { id: event.target.value })}
										/>
										<input
											value={override.name}
											placeholder="显示名（可选）"
											onChange={(event) => patchOverride(index, { name: event.target.value })}
										/>
										<div className={styles.overrideMeta}>
											<label className={styles.ctxField}>
												<span>推理</span>
												<select
													value={override.reasoning}
													onChange={(event) =>
														patchOverride(index, {
															reasoning: event.target.value as OverrideDraft["reasoning"],
														})
													}
												>
													<option value="">不变</option>
													<option value="true">支持</option>
													<option value="false">不支持</option>
												</select>
											</label>
											<label className={styles.numField}>
												<span>上下文</span>
												<input
													value={override.contextWindow}
													placeholder="不改"
													inputMode="numeric"
													onChange={(event) =>
														patchOverride(index, { contextWindow: event.target.value })
													}
												/>
											</label>
											<label className={styles.numField}>
												<span>最大输出</span>
												<input
													value={override.maxTokens}
													placeholder="不改"
													inputMode="numeric"
													onChange={(event) =>
														patchOverride(index, { maxTokens: event.target.value })
													}
												/>
											</label>
											{override.fields.length > 0 ? (
												<span className={styles.fieldHint}>已设置：{override.fields.join(" · ")}</span>
											) : null}
											<button
												type="button"
												className={styles.iconButton}
												aria-label="移除这条模型覆盖"
												onClick={() =>
													patch({
														modelOverrides: draft.modelOverrides.filter((_, at) => at !== index),
													})
												}
											>
												<SvgIcon name="close" size={10} />
											</button>
										</div>
										<div className={styles.overrideMeta}>
											{costFields(override.cost, (cost) => patchOverride(index, { cost }))}
										</div>
										{jsonField(
											"samplingParams（JSON）",
											override.samplingParams,
											(samplingParams) => patchOverride(index, { samplingParams }),
											problems.json?.[`override.${index}.samplingParams`],
											'{"temperature": 0.2}',
										)}
										{jsonField(
											"thinkingLevelMap（JSON，null 隐藏该档）",
											override.thinkingLevelMap,
											(thinkingLevelMap) => patchOverride(index, { thinkingLevelMap }),
											problems.json?.[`override.${index}.thinkingLevelMap`],
											'{"off": null, "max": "max"}',
										)}
									</div>
								))}
								{problems.overrides ? <span className={styles.fieldError}>{problems.overrides}</span> : null}
								{problems.overrideCost ? (
									<span className={styles.fieldError}>{problems.overrideCost}</span>
								) : null}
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
