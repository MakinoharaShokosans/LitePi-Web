/**
 * One read-only `GET` against a provider's model list, behind the panel's 测试连接
 * button: what the endpoint answered, how long it took, and a failure a person can act on.
 */

import { join } from "node:path";
import type { ProviderProbe } from "../../shared/types.ts";
import { HttpError } from "../http/http-error.ts";
import { readObject } from "../fs/json-file.ts";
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
