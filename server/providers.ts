/**
 * The two configuration files the console may edit, and the rules for editing them.
 *
 * `models.json` declares providers and their models; `auth.json` holds credentials
 * written by `pi auth login`. The bridge does not import pi's modules, so it reads
 * and writes the documented JSON shape itself and leaves every field it does not
 * manage exactly as it found it.
 *
 * Keys travel one way: they are written here and never returned to the browser.
 */

import { chmod, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type {
	CredentialSource,
	ProviderCatalogEntry,
	ProviderInput,
	ProviderProbe,
	ProviderSnapshot,
	ProviderView,
} from "../shared/types.ts";
import { BUILTIN_PROVIDERS, builtinProvider } from "./catalog.ts";
import { HttpError } from "./http-error.ts";

const MODELS_FILE = "models.json";
const AUTH_FILE = "auth.json";
const MODELS_SCHEMA = "https://pi.dev/schemas/models.schema.json";
/** 0600 on our own writes: these files hold API keys. */
const FILE_MODE = 0o600;
const PROVIDER_ID = /^[a-z0-9][a-z0-9._-]*$/i;

interface ModelsConfig {
	$schema?: string;
	providers?: Record<string, Record<string, unknown>>;
	[key: string]: unknown;
}

/** Reads a JSON object file; a missing file is an empty object, not an error. */
async function readObject(path: string): Promise<Record<string, unknown>> {
	const text = await readFile(path, "utf8").catch(() => null);
	if (text === null || text.trim().length === 0) return {};
	const parsed: unknown = JSON.parse(text);
	if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
		throw new Error(`${path} is not a JSON object`);
	}
	return parsed as Record<string, unknown>;
}

/** Writes JSON atomically and owner-only; a failed rename leaves the old file alone. */
async function writeObject(path: string, data: unknown): Promise<void> {
	await mkdir(dirname(path), { recursive: true, mode: 0o700 });
	const temporary = `${path}.${process.pid}.tmp`;
	await writeFile(temporary, `${JSON.stringify(data, null, 2)}\n`, { encoding: "utf8", mode: FILE_MODE });
	await chmod(temporary, FILE_MODE);
	await rename(temporary, path);
}

/**
 * Whether a configured value would supply a credential.
 *
 * `models.json` accepts a literal, `$NAME`/`${NAME}` environment interpolation, or
 * `!command`; `$$` and `$!` are escapes for a literal `$` and `!`.
 */
function suppliesKey(value: unknown, env: NodeJS.ProcessEnv): boolean {
	if (typeof value !== "string" || value.length === 0) return false;
	if (value.startsWith("$$") || value.startsWith("$!")) return true;
	if (value.startsWith("!")) return true;
	const match = /^\$\{?([A-Za-z_][A-Za-z0-9_]*)\}?$/.exec(value);
	if (match?.[1] !== undefined) return (env[match[1]] ?? "").length > 0;
	return true;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
	if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
	return value as Record<string, unknown>;
}

/** Provider entries as objects; anything else under `providers` is not ours to keep. */
function providerEntries(value: unknown): Record<string, Record<string, unknown>> {
	const kept: Record<string, Record<string, unknown>> = {};
	for (const [id, entry] of Object.entries(asRecord(value) ?? {})) {
		const record = asRecord(entry);
		if (record !== undefined) kept[id] = record;
	}
	return kept;
}

/** The model fields the panel shows; everything else in the file stays private to pi. */
function readConfigModels(entry: Record<string, unknown>): ProviderView["models"] {
	const list = Array.isArray(entry.models) ? entry.models : [];
	const kept: ProviderView["models"] = [];
	for (const item of list) {
		const record = asRecord(item);
		if (record === undefined || typeof record.id !== "string" || record.id.length === 0) continue;
		const input = Array.isArray(record.input) ? record.input : [];
		kept.push({
			id: record.id,
			...(typeof record.name === "string" ? { name: record.name } : {}),
			...(typeof record.contextWindow === "number" ? { contextWindow: record.contextWindow } : {}),
			...(record.reasoning === true ? { reasoning: true } : {}),
			...(input.includes("image") ? { image: true } : {}),
		});
	}
	return kept;
}

/** Where a usable credential comes from, most specific first. */
function credentialOf(
	id: string,
	entry: Record<string, unknown> | undefined,
	auth: Record<string, unknown>,
	env: NodeJS.ProcessEnv,
): CredentialSource {
	if (entry !== undefined && suppliesKey(entry.apiKey, env)) return "config";
	if (auth[id] !== undefined) return "auth";
	const builtin = builtinProvider(id);
	if (builtin !== undefined && builtin.env.some((name) => (env[name] ?? "").length > 0)) return "env";
	return null;
}

/**
 * Everything the settings panel shows: providers from `models.json` (editable),
 * providers pi reports as configured, credentials only `auth.json` knows about, and
 * the picker's list of every provider pi ships.
 */
export async function describeProviders(
	agentDir: string,
	live: readonly { provider: string }[],
): Promise<ProviderSnapshot> {
	const modelsPath = join(agentDir, MODELS_FILE);
	const authPath = join(agentDir, AUTH_FILE);
	const config = providerEntries((await readObject(modelsPath)).providers);
	const auth = await readObject(authPath);

	const liveCounts = new Map<string, number>();
	for (const model of live) liveCounts.set(model.provider, (liveCounts.get(model.provider) ?? 0) + 1);

	const providers: ProviderView[] = [];
	for (const [id, entry] of Object.entries(config)) {
		const builtin = builtinProvider(id);
		providers.push({
			id,
			...(typeof entry.name === "string" ? { name: entry.name } : {}),
			...(typeof entry.baseUrl === "string" ? { baseUrl: entry.baseUrl } : {}),
			...(typeof entry.api === "string" ? { api: entry.api } : {}),
			models: readConfigModels(entry),
			credential: credentialOf(id, entry, auth, process.env),
			builtin: builtin !== undefined,
			oauth: builtin?.oauth ?? false,
			oauthCredential: asRecord(auth[id])?.type === "oauth",
			env: builtin?.env ?? [],
			fromConfig: true,
			liveModels: liveCounts.get(id) ?? 0,
		});
	}

	const known = new Set(providers.map((provider) => provider.id));
	for (const id of [...liveCounts.keys(), ...Object.keys(auth)]) {
		if (known.has(id)) continue;
		known.add(id);
		const builtin = builtinProvider(id);
		providers.push({
			id,
			...(builtin !== undefined ? { name: builtin.name } : {}),
			models: [],
			credential: credentialOf(id, undefined, auth, process.env),
			builtin: builtin !== undefined,
			oauth: builtin?.oauth ?? false,
			oauthCredential: asRecord(auth[id])?.type === "oauth",
			env: builtin?.env ?? [],
			fromConfig: false,
			liveModels: liveCounts.get(id) ?? 0,
		});
	}

	providers.sort((left, right) => Number(right.fromConfig) - Number(left.fromConfig) || left.id.localeCompare(right.id));

	const catalog: ProviderCatalogEntry[] = BUILTIN_PROVIDERS.map((provider) => {
		const credential = credentialOf(provider.id, config[provider.id], auth, process.env);
		const stored = asRecord(auth[provider.id]);
		return {
			id: provider.id,
			name: provider.name,
			credential,
			oauthCredential: stored?.type === "oauth",
			builtin: true,
			oauth: provider.oauth,
			env: provider.env,
		};
	});
	for (const provider of providers) {
		if (provider.builtin) continue;
		const stored = asRecord(auth[provider.id]);
		catalog.push({
			id: provider.id,
			name: provider.name ?? provider.id,
			credential: provider.credential,
			oauthCredential: stored?.type === "oauth",
			builtin: false,
			oauth: false,
			env: [],
		});
	}
	catalog.sort((left, right) => Number(right.credential !== null) - Number(left.credential !== null) || left.id.localeCompare(right.id));

	return { modelsFile: modelsPath, authFile: authPath, providers, catalog };
}

function requireString(value: unknown, field: string): string {
	if (typeof value !== "string" || value.trim().length === 0) {
		throw HttpError.badRequest(`${field} is required`);
	}
	return value.trim();
}

/** Rejects control characters: a key or URL must stay one line in the file and in logs. */
function singleLine(value: string, field: string): string {
	if (/[\r\n]/.test(value)) throw HttpError.badRequest(`${field} must be a single line`);
	return value;
}

/**
 * Adds or updates one provider in `models.json`.
 *
 * Fields the panel does not manage (`headers`, `compat`, `modelOverrides`, model
 * costs, ...) stay untouched, and the model list is written as given because the panel
 * always loads and sends the full list it showed.
 */
export async function saveProvider(agentDir: string, input: ProviderInput): Promise<void> {
	const id = singleLine(requireString(input.id, "id"), "id");
	if (!PROVIDER_ID.test(id)) {
		throw HttpError.badRequest("id may contain letters, digits, dot, dash and underscore only");
	}

	const baseUrl = singleLine(requireString(input.baseUrl, "baseUrl"), "baseUrl");
	let parsed: URL;
	try {
		parsed = new URL(baseUrl);
	} catch {
		throw HttpError.badRequest("baseUrl must be an absolute http(s) URL");
	}
	if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
		throw HttpError.badRequest("baseUrl must be an absolute http(s) URL");
	}

	const api = singleLine(requireString(input.api, "api"), "api");
	if (!Array.isArray(input.models) || input.models.length === 0) {
		throw HttpError.badRequest("at least one model is required");
	}

	const path = join(agentDir, MODELS_FILE);
	const config: ModelsConfig = await readObject(path);
	const providers = providerEntries(config.providers);
	const existing = providers[id] ?? {};

	// Models the panel cannot show (cost, headers, compat, inputLimits) survive under
	// the same id: editing a row must not silently drop metadata written by hand.
	const previousModels = new Map<string, Record<string, unknown>>();
	for (const item of Array.isArray(existing.models) ? existing.models : []) {
		const record = asRecord(item);
		if (record !== undefined && typeof record.id === "string") previousModels.set(record.id, record);
	}

	const seen = new Set<string>();
	const models = input.models.map((model) => {
		const modelId = singleLine(requireString(model.id, "model id"), "model id");
		if (seen.has(modelId)) throw HttpError.badRequest(`duplicate model id: ${modelId}`);
		seen.add(modelId);

		const before = previousModels.get(modelId);
		const beforeInput = Array.isArray(before?.input) ? before.input : [];
		return {
			...before,
			id: modelId,
			...(typeof model.name === "string" && model.name.trim().length > 0
				? { name: model.name.trim() }
				: {}),
			...(typeof model.contextWindow === "number" && Number.isFinite(model.contextWindow) && model.contextWindow > 0
				? { contextWindow: Math.round(model.contextWindow) }
				: {}),
			...(typeof model.maxTokens === "number" && Number.isFinite(model.maxTokens) && model.maxTokens > 0
				? { maxTokens: Math.round(model.maxTokens) }
				: {}),
			// An unticked box means "not this", so it writes the negative only when the
			// file said otherwise; otherwise the field stays absent.
			...(model.reasoning === true ? { reasoning: true } : before?.reasoning === true ? { reasoning: false } : {}),
			...(model.image === true ? { input: ["text", "image"] } : beforeInput.includes("image") ? { input: ["text"] } : {}),
		};
	});

	const merged: Record<string, unknown> = { ...existing, baseUrl, api };
	// Same rule as the key: omitted keeps what is there, an empty string clears it.
	if (input.name !== undefined) {
		const name = input.name.trim();
		if (name.length > 0) merged.name = name;
		else delete merged.name;
	}

	if (input.apiKey !== undefined) {
		const key = singleLine(input.apiKey, "apiKey");
		if (key.length > 0) merged.apiKey = key;
		else delete merged.apiKey;
	}

	merged.models = models;

	config.$schema ??= MODELS_SCHEMA;
	config.providers = { ...providers, [id]: merged };
	await writeObject(path, config);
}

/** Removes one provider from `models.json`; other entries and top-level fields stay. */
export async function removeProvider(agentDir: string, id: string): Promise<void> {
	const path = join(agentDir, MODELS_FILE);
	const config: ModelsConfig = await readObject(path);
	const providers = providerEntries(config.providers);
	if (providers[id] === undefined) {
		throw HttpError.notFound(`${id} is not defined in ${MODELS_FILE}`);
	}
	const remaining = { ...providers };
	delete remaining[id];
	config.providers = remaining;
	await writeObject(path, config);
}

/**
 * Sets or clears the API key `auth.json` holds for a provider.
 *
 * An account login (`type: "oauth"`) is refused rather than replaced: that credential
 * belongs to `pi auth login`, and overwriting it would silently log the user out.
 */
export async function saveProviderKey(
	agentDir: string,
	provider: string,
	key: string | null,
): Promise<void> {
	const id = singleLine(requireString(provider, "provider"), "provider");
	const path = join(agentDir, AUTH_FILE);
	const auth = await readObject(path);
	const existing = asRecord(auth[id]);
	if (existing?.type === "oauth" && key !== null) {
		throw HttpError.conflict(`${id} 已用账号登录，请先注销该账号再保存 API 密钥`);
	}

	if (key === null) {
		if (existing === undefined) throw HttpError.notFound(`${id} has no stored key`);
		const remaining = { ...auth };
		delete remaining[id];
		await writeObject(path, remaining);
	} else {
		const value = singleLine(requireString(key, "key"), "key");
		await writeObject(path, { ...auth, [id]: { type: "api_key", key: value } });
	}
}
/**
 * How to reach each API's model list. A probe only reads, so a wrong baseUrl cannot
 * send a billable request or a malformed one to a provider that works.
 */
const PROBE_ENDPOINTS: Record<string, { path: string; auth: "bearer" | "x-api-key" | "api-key" | "query" }> = {
	"openai-completions": { path: "/models", auth: "bearer" },
	"openai-responses": { path: "/models", auth: "bearer" },
	"azure-openai-responses": { path: "/models", auth: "api-key" },
	"anthropic-messages": { path: "/v1/models", auth: "x-api-key" },
	"mistral-conversations": { path: "/v1/models", auth: "bearer" },
	"google-generative-ai": { path: "/models", auth: "query" },
};

const PROBE_TIMEOUT_MS = 8000;
const PROBE_SNIPPET = 140;

/** Appends `path` to `baseUrl`, dropping a repeated version segment (`/v1` + `/v1/models`). */
function joinProbeUrl(baseUrl: string, path: string): string {
	const trimmed = baseUrl.replace(/\/+$/, "");
	const version = path.split("/")[1];
	if (version !== undefined && trimmed.endsWith(`/${version}`)) return `${trimmed}${path.slice(version.length + 1)}`;
	return `${trimmed}${path}`;
}

/**
 * The key a probe would send: the literal in `models.json`, an environment reference,
 * or the `auth.json` credential. A `!command` key is not executed here.
 */
async function probeKey(
	agentDir: string,
	id: string,
	entry: Record<string, unknown>,
): Promise<{ value?: string; note: string }> {
	const configured = typeof entry.apiKey === "string" ? entry.apiKey : "";
	if (configured.startsWith("!")) return { note: "密钥由命令生成，探测不执行命令" };
	if (configured.startsWith("$$") || configured.startsWith("$!")) return { value: configured.slice(1), note: "" };

	const reference = /^\$\{?([A-Za-z_][A-Za-z0-9_]*)\}?$/.exec(configured);
	if (reference?.[1] !== undefined) {
		const name = reference[1];
		const value = process.env[name];
		return value === undefined || value.length === 0
			? { note: `环境变量 ${name} 未设置` }
			: { value, note: "" };
	}
	if (configured.length > 0) return { value: configured, note: "" };

	const auth = asRecord(await readObject(join(agentDir, AUTH_FILE)));
	const credential = asRecord(auth?.[id]);
	const stored = typeof credential?.key === "string" ? credential.key : "";
	return stored.length > 0 ? { value: stored, note: "" } : { note: "" };
}

/** Counts models in an OpenAI/Anthropic/Google style listing, without trusting the shape. */
function countModels(payload: unknown): number | undefined {
	const record = asRecord(payload);
	for (const key of ["data", "models"]) {
		const list = record?.[key];
		if (Array.isArray(list)) return list.length;
	}
	return undefined;
}

/** Turns a fetch failure into something a person can act on. */
function probeFailure(cause: unknown): string {
	const error = cause instanceof Error ? cause : undefined;
	if (error?.name === "TimeoutError") return `超时（${PROBE_TIMEOUT_MS / 1000} 秒）`;
	const code = (error as { cause?: { code?: unknown } } | undefined)?.cause?.code;
	switch (typeof code === "string" ? code : "") {
		case "ECONNREFUSED":
			return "连接被拒绝：该端口没有服务在监听";
		case "ENOTFOUND":
			return "域名解析失败";
		case "ECONNRESET":
			return "连接被重置";
		case "ETIMEDOUT":
			return "连接超时";
		case "CERT_HAS_EXPIRED":
			return "证书已过期";
		case "SELF_SIGNED_CERT_IN_CHAIN":
		case "UNABLE_TO_VERIFY_LEAF_SIGNATURE":
			return "证书无法验证（自签名？）";
		default:
			return error?.message ?? String(cause);
	}
}

/** One `GET` against the provider's model list, used by the panel's 测试连接 button. */
export async function probeProvider(agentDir: string, id: string): Promise<ProviderProbe> {
	const started = Date.now();
	const entries = providerEntries((await readObject(join(agentDir, MODELS_FILE))).providers);
	const entry = entries[id];
	if (entry === undefined) throw HttpError.notFound(`${id} is not defined in ${MODELS_FILE}`);

	const baseUrl = typeof entry.baseUrl === "string" ? entry.baseUrl.trim() : "";
	const api = typeof entry.api === "string" ? entry.api.trim() : "";
	if (baseUrl.length === 0) throw HttpError.badRequest("baseUrl is required to probe");
	if (api.length === 0) throw HttpError.badRequest("api is required to probe");

	const spec = PROBE_ENDPOINTS[api];
	if (spec === undefined) {
		return { ok: false, detail: `无法自动探测 api「${api}」；保存后重载，用一条消息验证`, ms: Date.now() - started };
	}

	const { value: key, note } = await probeKey(agentDir, id, entry);
	const headers: Record<string, string> = { accept: "application/json" };
	let url: string;
	if (spec.auth === "query") {
		url = joinProbeUrl(baseUrl, spec.path);
		if (key !== undefined) url += `${url.includes("?") ? "&" : "?"}key=${encodeURIComponent(key)}`;
	} else {
		url = joinProbeUrl(baseUrl, spec.path);
		if (key !== undefined) {
			if (spec.auth === "bearer") headers.authorization = `Bearer ${key}`;
			else if (spec.auth === "x-api-key") {
				headers["x-api-key"] = key;
				headers["anthropic-version"] = "2023-06-01";
			} else headers["api-key"] = key;
		}
	}

	const suffix = note.length > 0 ? `（${note}）` : key === undefined ? "（无密钥）" : "";
	try {
		const response = await fetch(url, { headers, signal: AbortSignal.timeout(PROBE_TIMEOUT_MS) });
		const ms = Date.now() - started;
		if (!response.ok) {
			const body = (await response.text()).replace(/\s+/g, " ").slice(0, PROBE_SNIPPET);
			return {
				ok: false,
				status: response.status,
				detail: `HTTP ${response.status}${body.length > 0 ? ` · ${body}` : ""}${suffix}`,
				ms,
			};
		}
		const payload: unknown = await response.json().catch(() => undefined);
		const count = countModels(payload);
		return {
			ok: true,
			status: response.status,
			detail: `HTTP ${response.status}${count === undefined ? " · 可访问" : ` · ${count} 个模型`}${suffix}`,
			ms,
		};
	} catch (cause) {
		return { ok: false, detail: `连接失败：${probeFailure(cause)}${suffix}`, ms: Date.now() - started };
	}
}

/** Removes a provider's credential from `auth.json`, whatever its kind. */
export async function signOutProvider(agentDir: string, provider: string): Promise<void> {
	const id = singleLine(requireString(provider, "provider"), "provider");
	const path = join(agentDir, AUTH_FILE);
	const auth = await readObject(path);
	if (asRecord(auth[id]) === undefined) throw HttpError.notFound(`${id} 没有存储的凭据`);
	const remaining = { ...auth };
	delete remaining[id];
	await writeObject(path, remaining);
}
