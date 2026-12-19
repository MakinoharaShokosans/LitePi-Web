/**
 * What the settings panel is shown about providers: the entries `models.json` declares,
 * the providers pi reports as configured, the credentials only `auth.json` knows about,
 * and the picker's list of every provider pi ships.
 *
 * Values stay on disk. Headers and sampling parameters are reported by name, and a
 * credential only by where it comes from, so nothing shown can carry a key out.
 */

import { join } from "node:path";
import type {
	CredentialSource,
	ModelCostInput,
	ProviderCatalogEntry,
	ProviderSnapshot,
	ProviderView,
} from "../../shared/types.ts";
import { BUILTIN_PROVIDERS, builtinProvider } from "../pi/catalog.ts";
import { readObject } from "../fs/json-file.ts";
import { AUTH_FILE, asRecord, COST_KEYS, MODELS_FILE, providerEntries } from "./config.ts";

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

/** Only the prices with a usable number are reported; a cost object with none is no cost. */
function readCost(value: unknown): ModelCostInput | undefined {
	const record = asRecord(value);
	if (record === undefined) return undefined;
	const cost: ModelCostInput = {};
	for (const key of COST_KEYS) {
		const amount = record[key];
		if (typeof amount === "number" && Number.isFinite(amount)) cost[key] = amount;
	}
	return Object.keys(cost).length > 0 ? cost : undefined;
}

/**
 * Which fields each `modelOverrides` entry sets, as dotted names. Values stay on disk: an
 * override merges field by field, so the panel only has to know what it must not drop.
 */
function readOverrides(entry: Record<string, unknown>): ProviderView["modelOverrides"] {
	const overrides = asRecord(entry.modelOverrides);
	if (overrides === undefined) return undefined;
	const kept: NonNullable<ProviderView["modelOverrides"]> = [];
	for (const [id, value] of Object.entries(overrides)) {
		const record = asRecord(value);
		if (record === undefined) continue;
		const fields: string[] = [];
		for (const [field, setting] of Object.entries(record)) {
			const nested = field === "cost" ? asRecord(setting) : undefined;
			if (nested === undefined) fields.push(field);
			else for (const key of Object.keys(nested)) fields.push(`cost.${key}`);
		}
		kept.push({ id, fields });
	}
	return kept.length > 0 ? kept : undefined;
}

/** The model fields the panel shows; everything else in the file stays private to pi. */
function readConfigModels(entry: Record<string, unknown>): ProviderView["models"] {
	const list = Array.isArray(entry.models) ? entry.models : [];
	const kept: ProviderView["models"] = [];
	for (const item of list) {
		const record = asRecord(item);
		if (record === undefined || typeof record.id !== "string" || record.id.length === 0) continue;
		const input = Array.isArray(record.input) ? record.input : [];
		const cost = readCost(record.cost);
		// Names only: a sampling parameter's value is the request's business, not the browser's.
		const samplingParams = asRecord(record.samplingParams);
		kept.push({
			id: record.id,
			...(typeof record.name === "string" ? { name: record.name } : {}),
			...(typeof record.contextWindow === "number" ? { contextWindow: record.contextWindow } : {}),
			...(typeof record.maxTokens === "number" ? { maxTokens: record.maxTokens } : {}),
			...(record.reasoning === true ? { reasoning: true } : {}),
			...(input.includes("image") ? { image: true } : {}),
			...(cost !== undefined ? { cost } : {}),
			...(samplingParams !== undefined && Object.keys(samplingParams).length > 0
				? { samplingParams: Object.keys(samplingParams) }
				: {}),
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
		// Header names only: a value may hold a key, and keys travel one way.
		const headers = Object.keys(asRecord(entry.headers) ?? {});
		const compat = Object.keys(asRecord(entry.compat) ?? {});
		const modelOverrides = readOverrides(entry);
		providers.push({
			id,
			...(typeof entry.name === "string" ? { name: entry.name } : {}),
			...(typeof entry.baseUrl === "string" ? { baseUrl: entry.baseUrl } : {}),
			...(typeof entry.api === "string" ? { api: entry.api } : {}),
			models: readConfigModels(entry),
			...(headers.length > 0 ? { headers } : {}),
			...(compat.length > 0 ? { compat } : {}),
			...(entry.authHeader === true ? { authHeader: true } : {}),
			...(modelOverrides !== undefined ? { modelOverrides } : {}),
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
