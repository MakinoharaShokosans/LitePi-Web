/**
 * The pure half of the provider panel: the shape of a draft, how it is read off a
 * provider, how it becomes a request, and what blocks a save. Nothing here touches
 * React or the bridge, so every rule below is testable on its own.
 */

import type { ModelCostInput, ModelOverrideInput, ProviderInput, ProviderView } from "../../api/types.ts";

export const API_PRESETS = [
	"openai-completions",
	"openai-responses",
	"openai-codex-responses",
	"anthropic-messages",
	"google-generative-ai",
	"google-vertex",
	"azure-openai-responses",
	"bedrock-converse-stream",
	"mistral-conversations",
	"pi-messages",
];

/** The four prices the panel edits, in USD per million tokens; a blank box unset one. */
export type CostKey = "input" | "output" | "cacheRead" | "cacheWrite";

export const COST_FIELDS: { key: CostKey; label: string }[] = [
	{ key: "input", label: "输入" },
	{ key: "output", label: "输出" },
	{ key: "cacheRead", label: "缓存读" },
	{ key: "cacheWrite", label: "缓存写" },
];

export type CostDraft = Record<CostKey, string>;

export const EMPTY_COST: CostDraft = { input: "", output: "", cacheRead: "", cacheWrite: "" };

export interface HeaderDraft {
	name: string;
	/** Empty keeps the stored value: a header value may hold a key and never comes back. */
	value: string;
}

export interface ModelDraft {
	id: string;
	name: string;
	contextWindow: string;
	reasoning: boolean;
	image: boolean;
	cost: CostDraft;
	samplingParams: string;
	/** Existing API parameter keys are never shown; save preserves their values. */
	storedSamplingParams?: string[];
	/** Existing model costs are shown only as key names; their values stay on disk. */
	storedCostFields?: string[];
}

export interface OverrideDraft {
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

export interface Draft {
	id: string;
	name: string;
	baseUrl: string;
	api: string;
	apiKey: string;
	/** True once the user typed a key; otherwise the stored key is kept. */
	apiKeyTouched: boolean;
	headers: HeaderDraft[];
	/** compat fields not editable in this panel remain in the stored model. */
	storedCompatFields?: string[];
	storedHeaders?: string[];
	compat: string;
	authHeader: boolean;
	/** "" is no account flow; the file's own value is never reported, so it is only added. */
	oauth: "" | "radius";
	models: ModelDraft[];
	modelOverrides: OverrideDraft[];
	/** True when an entry with this id already exists in `models.json`. */
	existing: boolean;
}
export interface Problems {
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
export const PROVIDER_ID = /^[a-z0-9][a-z0-9._-]*$/i;

/** Same rule the bridge enforces, so a bad header name is caught before the request. */
export const HEADER_NAME = /^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/;

export const PRICE_ERROR = "价格要填非负数字（$ / 百万 tokens）";

export const EMPTY_MODEL: ModelDraft = {
	id: "",
	name: "",
	contextWindow: "",
	reasoning: false,
	image: false,
	cost: { ...EMPTY_COST },
	samplingParams: "",
};

export const EMPTY_OVERRIDE: OverrideDraft = {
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

export const EMPTY_DRAFT: Draft = {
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
	models: [{ ...EMPTY_MODEL, cost: { ...EMPTY_COST } }],
	modelOverrides: [],
	existing: false,
};

export function costDraft(cost?: ModelCostInput): CostDraft {
	const draft = { ...EMPTY_COST };
	for (const { key } of COST_FIELDS) {
		const amount = cost?.[key];
		if (amount !== undefined) draft[key] = String(amount);
	}
	return draft;
}

export function draftFrom(provider: ProviderView): Draft {
	return {
		id: provider.id,
		name: provider.name ?? "",
		baseUrl: provider.baseUrl ?? "",
		api: provider.api ?? "openai-completions",
		apiKey: "",
		apiKeyTouched: false,
		// Names only: a stored value is never shown, so a blank box means "keep it".
		headers: (provider.headers ?? []).map((name) => ({ name, value: "" })),
		storedHeaders: provider.headers,
		storedCompatFields: provider.compat,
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
						...(model.samplingParams !== undefined ? { storedSamplingParams: model.samplingParams } : {}),
						...(model.cost !== undefined ? { storedCostFields: Object.keys(model.cost) } : {}),
				}))
				: [{ ...EMPTY_MODEL, contextWindow: "128000", cost: { ...EMPTY_COST } }],
		modelOverrides: (provider.modelOverrides ?? []).map((entry) => ({
			...EMPTY_OVERRIDE,
			cost: { ...EMPTY_COST },
			id: entry.id,
			existing: true,
			...(entry.fields !== undefined ? { fields: entry.fields } : {}),
		})),
		existing: true,
	};
}

export type ParsedObject = { ok: true; value?: Record<string, unknown> } | { ok: false; message: string };

/** A JSON box: empty means "not set", so the field is not sent and the file keeps its value. */
export function parseObjectText(text: string): ParsedObject {
	if (text.trim().length === 0) return { ok: true };
	let parsed: unknown;
	try {
		parsed = JSON.parse(text);
	} catch (cause) {
		return { ok: false, message: cause instanceof Error ? cause.message : String(cause) };
	}
	if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
		return { ok: false, message: "需要一个 JSON 对象" };
	}
	return { ok: true, value: parsed as Record<string, unknown> };
}

/** A price box: `undefined` is unset, `null` is not a number; the bridge decides the rest. */
export function amountOf(text: string): number | undefined | null {
	if (text.trim().length === 0) return undefined;
	const amount = Number(text);
	return Number.isFinite(amount) && amount >= 0 ? amount : null;
}

/** The prices the draft names; a blank box is left out of the request, which unset it. */
export function costOf(cost: CostDraft): ModelCostInput {
	const amounts: ModelCostInput = {};
	for (const { key } of COST_FIELDS) {
		const amount = amountOf(cost[key]);
		if (typeof amount === "number") amounts[key] = amount;
	}
	return amounts;
}

export function badPrice(cost: CostDraft): boolean {
	return COST_FIELDS.some(({ key }) => amountOf(cost[key]) === null);
}

export function toInput(draft: Draft): ProviderInput {
	return {
		id: draft.id.trim(),
		...(draft.name.trim().length > 0 ? { name: draft.name.trim() } : {}),
		baseUrl: draft.baseUrl.trim(),
		api: draft.api.trim(),
		...(draft.apiKeyTouched ? { apiKey: draft.apiKey.trim() } : {}),
		...(draft.headers.some((header) => header.name.trim().length > 0)
			? { headers: Object.fromEntries(draft.headers.map((header) => [header.name.trim(), ""]).filter(([name]) => name.length > 0)) }
			: draft.storedHeaders !== undefined ? { headers: Object.fromEntries(draft.storedHeaders.map((name) => [name, ""])) } : {}),
		models: draft.models
			.filter((model) => model.id.trim().length > 0)
			.map((model) => ({
				id: model.id.trim(),
				...(model.name.trim().length > 0 ? { name: model.name.trim() } : {}),
				...(model.contextWindow.trim().length > 0 && Number.isFinite(Number(model.contextWindow))
					? { contextWindow: Number(model.contextWindow) }
					: {}),
				...(model.reasoning ? { reasoning: true } : {}),
				...(model.image ? { image: true } : {}),
				...(Object.keys(costOf(model.cost)).length > 0 ? { cost: costOf(model.cost) } : {}),
			})),
		modelOverrides: draft.modelOverrides.flatMap((override) => {
			const input = overrideOf(override);
			return input === undefined ? [] : [input];
		}),
	};
}

/** One override row as a request; a row with no id yet is just a row being typed. */
export function overrideOf(override: OverrideDraft): ModelOverrideInput | undefined {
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
export function problemsOf(draft: Draft): Problems {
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
