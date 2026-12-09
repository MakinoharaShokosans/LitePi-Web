/**
 * The provider block of `models.json`, and the JSON file primitives both config files share.
 *
 * `models.json` declares providers and their models; the console edits the fields it
 * manages and leaves every other field exactly as it found it. `readObject` and
 * `writeObject` below are also how `auth.json` is read and written, so there is one
 * atomic-write shape in this directory: a failed rename leaves the old file alone.
 *
 * Keys travel one way: a key sent here is written and never returned to the browser.
 */

import { chmod, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { ModelCostInput, ModelOverrideInput, ProviderInput } from "../../shared/types.ts";
import { HttpError } from "../http/http-error.ts";

export const MODELS_FILE = "models.json";
export const AUTH_FILE = "auth.json";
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
export async function readObject(path: string): Promise<Record<string, unknown>> {
	const text = await readFile(path, "utf8").catch(() => null);
	if (text === null || text.trim().length === 0) return {};
	const parsed: unknown = JSON.parse(text);
	if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
		throw new Error(`${path} is not a JSON object`);
	}
	return parsed as Record<string, unknown>;
}

/** Writes JSON atomically and owner-only; a failed rename leaves the old file alone. */
export async function writeObject(path: string, data: unknown): Promise<void> {
	await mkdir(dirname(path), { recursive: true, mode: 0o700 });
	const temporary = `${path}.${process.pid}.tmp`;
	await writeFile(temporary, `${JSON.stringify(data, null, 2)}\n`, { encoding: "utf8", mode: FILE_MODE });
	await chmod(temporary, FILE_MODE);
	await rename(temporary, path);
}

export function asRecord(value: unknown): Record<string, unknown> | undefined {
	if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
	return value as Record<string, unknown>;
}

/** Provider entries as objects; anything else under `providers` is not ours to keep. */
export function providerEntries(value: unknown): Record<string, Record<string, unknown>> {
	const kept: Record<string, Record<string, unknown>> = {};
	for (const [id, entry] of Object.entries(asRecord(value) ?? {})) {
		const record = asRecord(entry);
		if (record !== undefined) kept[id] = record;
	}
	return kept;
}

/** The four prices the panel edits, in USD per million tokens. */
export const COST_KEYS = ["input", "output", "cacheRead", "cacheWrite"] as const;

/** Header names are RFC 9110 tokens; anything else is not a header whatever `fetch` does. */
const HEADER_NAME = /^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/;

export function requireString(value: unknown, field: string): string {
	if (typeof value !== "string" || value.trim().length === 0) {
		throw HttpError.badRequest(`${field} is required`);
	}
	return value.trim();
}

/** A JSON object as written; an array or a scalar is not one, whatever `typeof` says. */
function requireObject(value: unknown, field: string): Record<string, unknown> {
	const record = asRecord(value);
	if (record === undefined) throw HttpError.badRequest(`${field} must be a JSON object`);
	return record;
}

/** A price pi would reject: not a finite, non-negative number of USD per million tokens. */
function requireAmount(value: unknown, field: string): number {
	if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
		throw HttpError.badRequest(`${field} must be a finite number >= 0`);
	}
	return value;
}

/**
 * The header names the panel sent, with the value it typed for each.
 *
 * An empty value keeps what the file already holds: the browser is never shown a stored
 * value (it may be a `$NAME` or a literal key), so it cannot send one back. A name left
 * out of the request is removed.
 */
function requireHeaders(value: unknown, stored: unknown): Record<string, string> {
	const given = asRecord(value);
	if (given === undefined) throw HttpError.badRequest("headers must be a JSON object of strings");
	const previous = asRecord(stored) ?? {};
	const kept: Record<string, string> = {};
	for (const [name, raw] of Object.entries(given)) {
		if (!HEADER_NAME.test(name)) throw HttpError.badRequest(`headers.${name}: not an HTTP header name`);
		if (typeof raw !== "string") throw HttpError.badRequest(`headers.${name} must be a string`);
		if (/[\r\n]/.test(raw)) throw HttpError.badRequest(`headers.${name} must be a single line`);
		const keptValue = raw.length > 0 ? raw : previous[name];
		if (typeof keptValue === "string" && keptValue.length > 0) kept[name] = keptValue;
	}
	return kept;
}

/**
 * The four prices the panel manages, merged over the rest of the cost object so prices it
 * does not show (`imageOutput`, `tiers`) stay as written. A price left out is removed,
 * which is what an empty box in the panel means.
 */
function modelCost(stored: unknown, given: ModelCostInput, where: string): Record<string, unknown> | undefined {
	const cost: Record<string, unknown> = { ...asRecord(stored) };
	for (const key of COST_KEYS) {
		const amount = given[key];
		if (amount === undefined) delete cost[key];
		else cost[key] = requireAmount(amount, `${where}.cost.${key}`);
	}
	return Object.keys(cost).length > 0 ? cost : undefined;
}

/**
 * Applies `modelOverrides` field by field.
 *
 * The list names every override the panel knows, so an id it no longer lists is dropped
 * (that is how the panel removes one). A field it does not send keeps the file's value:
 * `describeProviders` reports field names only, so a browser cannot send values back.
 * A result with no field left leaves no key at all.
 */
function mergeOverrides(
	stored: unknown,
	given: readonly ModelOverrideInput[],
): Record<string, Record<string, unknown>> {
	const previous = asRecord(stored);
	const written: Record<string, Record<string, unknown>> = {};
	for (const override of given) {
		const id = singleLine(requireString(override.id, "modelOverrides id"), "modelOverrides id");
		const where = `modelOverrides.${id}`;
		if (written[id] !== undefined) throw HttpError.badRequest(`duplicate modelOverrides id: ${id}`);
		const result: Record<string, unknown> = { ...(asRecord(previous?.[id]) ?? {}) };

		if (override.name !== undefined) {
			const name = override.name.trim();
			if (name.length > 0) result.name = name;
			else delete result.name;
		}
		if (override.reasoning !== undefined) result.reasoning = override.reasoning === true;
		for (const key of ["contextWindow", "maxTokens"] as const) {
			const amount = override[key];
			if (amount === undefined) continue;
			if (typeof amount !== "number" || !Number.isFinite(amount) || amount <= 0) {
				throw HttpError.badRequest(`${where}.${key} must be a positive number`);
			}
			result[key] = Math.round(amount);
		}
		if (override.cost !== undefined) {
			const cost: Record<string, unknown> = { ...asRecord(result.cost) };
			for (const key of COST_KEYS) {
				const amount = override.cost[key];
				if (amount !== undefined) cost[key] = requireAmount(amount, `${where}.cost.${key}`);
			}
			if (Object.keys(cost).length > 0) result.cost = cost;
			else delete result.cost;
		}
		if (override.samplingParams !== undefined) {
			const params = requireObject(override.samplingParams, `${where}.samplingParams`);
			if (Object.keys(params).length > 0) result.samplingParams = params;
			else delete result.samplingParams;
		}
		if (override.thinkingLevelMap !== undefined) {
			const given2 = requireObject(override.thinkingLevelMap, `${where}.thinkingLevelMap`);
			const map: Record<string, string | null> = {
				...(asRecord(result.thinkingLevelMap) as Record<string, string | null> | undefined),
			};
			for (const [level, mapped] of Object.entries(given2)) {
				if (mapped !== null && typeof mapped !== "string") {
					throw HttpError.badRequest(`${where}.thinkingLevelMap.${level} must be a string or null`);
				}
				map[level] = mapped;
			}
			if (Object.keys(map).length > 0) result.thinkingLevelMap = map;
			else delete result.thinkingLevelMap;
		}

		if (Object.keys(result).length > 0) written[id] = result;
	}
	return written;
}

/** Rejects control characters: a key or URL must stay one line in the file and in logs. */
export function singleLine(value: string, field: string): string {
	if (/[\r\n]/.test(value)) throw HttpError.badRequest(`${field} must be a single line`);
	return value;
}

/**
 * Adds or updates one provider in `models.json`.
 *
 * Every field the panel sends is merged into the entry that is already there, so keys the
 * panel does not manage (`inputLimits`, `promptCache`, model-level `headers`, ...) stay
 * byte-identical, and the model list is written as given because the panel always loads
 * and sends the full list it showed.
 */
export async function saveProvider(agentDir: string, input: ProviderInput): Promise<void> {
	const id = singleLine(requireString(input.id, "id"), "id");
	if (!PROVIDER_ID.test(id)) {
		throw HttpError.badRequest("id may contain letters, digits, dot, dash and underscore only");
	}

	// An account flow needs an address to run against, so it is answered before the
	// generic "baseUrl is required" would name the wrong field.
	if (input.oauth !== undefined) {
		if (input.oauth !== "radius") throw HttpError.badRequest('oauth must be "radius"');
		if (typeof input.baseUrl !== "string" || input.baseUrl.trim().length === 0) {
			throw HttpError.badRequest("oauth requires a baseUrl");
		}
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
		const written: Record<string, unknown> = {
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
		// Prices and sampling parameters are written only when the panel sent them, so a
		// provider saved from an older console keeps what the file already had.
		if (model.cost !== undefined) {
			const cost = modelCost(before?.cost, model.cost, `models.${modelId}`);
			if (cost === undefined) delete written.cost;
			else written.cost = cost;
		}
		if (model.samplingParams !== undefined) {
			const params = requireObject(model.samplingParams, `models.${modelId}.samplingParams`);
			if (Object.keys(params).length > 0) written.samplingParams = params;
			else delete written.samplingParams;
		}
		return written;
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

	// Omitted provider fields keep the file's value; an empty object clears the field.
	if (input.headers !== undefined) {
		const headers = requireHeaders(input.headers, existing.headers);
		if (Object.keys(headers).length > 0) merged.headers = headers;
		else delete merged.headers;
	}
	if (input.compat !== undefined) {
		const compat = requireObject(input.compat, "compat");
		if (Object.keys(compat).length > 0) merged.compat = compat;
		else delete merged.compat;
	}
	if (input.authHeader !== undefined) {
		if (input.authHeader) merged.authHeader = true;
		else delete merged.authHeader;
	}
	// Only ever added: the snapshot does not report whether the file has it, so a save
	// cannot tell "no account flow" from "not loaded" and must not clear it.
	if (input.oauth !== undefined) merged.oauth = "radius";

	if (input.modelOverrides !== undefined) {
		const overrides = mergeOverrides(existing.modelOverrides, input.modelOverrides);
		if (Object.keys(overrides).length > 0) merged.modelOverrides = overrides;
		else delete merged.modelOverrides;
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
