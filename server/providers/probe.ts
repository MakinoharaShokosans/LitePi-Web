/**
 * One read-only `GET` against a provider's model list, behind the panel's 测试连接
 * button: what the endpoint answered, how long it took, and a failure a person can act on.
 */

import { join } from "node:path";
import type { ProviderProbe, ProviderProbeInput } from "../../shared/types.ts";
import { HttpError } from "../http/http-error.ts";
import { readObject, withJsonFileLock, writeObject } from "../fs/json-file.ts";
import { AUTH_FILE, asRecord, MODELS_FILE, providerEntries } from "./config.ts";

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

function readModels(payload: unknown): { id: string; name?: string }[] | undefined {
	const record = asRecord(payload);
	const list = record?.data ?? record?.models;
	if (!Array.isArray(list)) return undefined;
	const models: { id: string; name?: string }[] = [];
	for (const item of list) {
		const model = asRecord(item);
		if (typeof model?.id !== "string" || model.id.trim().length === 0) return undefined;
		models.push({ id: model.id, ...(typeof model.name === "string" ? { name: model.name } : {}) });
	}
	return models.length > 0 ? models : undefined;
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

export async function probeProvider(agentDir: string, input: ProviderProbeInput): Promise<ProviderProbe> {
	const started = Date.now();
	const { provider: id } = input;
	const entries = providerEntries((await readObject(join(agentDir, MODELS_FILE))).providers);
	const entry = entries[id] ?? {};
	const baseUrl = typeof input.baseUrl === "string" ? input.baseUrl.trim() : typeof entry.baseUrl === "string" ? entry.baseUrl.trim() : "";
	const api = typeof input.api === "string" ? input.api.trim() : typeof entry.api === "string" ? entry.api.trim() : "";
	if (baseUrl.length === 0) throw HttpError.badRequest("baseUrl is required to fetch models");
	if (api.length === 0) throw HttpError.badRequest("API format is required to fetch models");

	const spec = PROBE_ENDPOINTS[api];
	if (spec === undefined) {
		return { ok: false, detail: `不支持自动获取 api「${api}」的模型列表`, ms: Date.now() - started };
	}

	const { value: storedKey, note } = await probeKey(agentDir, id, entry);
	const key = input.apiKey?.trim() || storedKey;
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
		const models = readModels(payload);
		if (models === undefined) {
			return { ok: false, status: response.status, detail: "端点未返回可识别的模型 ID；未导入任何内容", ms };
		}
		return {
			ok: true,
			status: response.status,
			detail: `HTTP ${response.status} · 获取 ${models.length} 个模型`,
			models,
			ms,
		};
	} catch (cause) {
		return { ok: false, detail: `连接失败：${probeFailure(cause)}${suffix}`, ms: Date.now() - started };
	}
}

/** Fetches model IDs for configured endpoints and persists only endpoint-returned identity fields. */
export async function syncProviderModels(agentDir: string): Promise<boolean> {
	const path = join(agentDir, MODELS_FILE);
	const initial = providerEntries((await readObject(path)).providers);
	let changed = false;
	for (const [id, configured] of Object.entries(initial)) {
		if (typeof configured.baseUrl !== "string" || typeof configured.api !== "string") continue;
		const result = await probeProvider(agentDir, { provider: id });
		if (!result.ok || result.models === undefined) continue;
		const fetchedModels = result.models;
		const didChange = await withJsonFileLock(path, async () => {
			const config = await readObject(path);
			const providers = providerEntries(config.providers);
			const current = providers[id];
			if (current === undefined || current.baseUrl !== configured.baseUrl || current.api !== configured.api) return false;
			const previous = Array.isArray(current.models) ? current.models : [];
			const byId = new Map(previous.flatMap((item) => {
				const model = asRecord(item);
				return typeof model?.id === "string" ? [[model.id, model] as const] : [];
			}));
			const next = fetchedModels.map((model) => ({
				...byId.get(model.id),
				id: model.id,
				...(model.name === undefined ? {} : { name: model.name }),
			}));
			if (JSON.stringify(previous) === JSON.stringify(next)) return false;
			current.models = next;
			config.providers = providers;
			await writeObject(path, config);
			return true;
		});
		changed ||= didChange;
	}
	return changed;
}
