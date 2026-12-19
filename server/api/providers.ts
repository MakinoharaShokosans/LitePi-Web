import type {
	BootstrapPayload,
	ProviderInput,
	ProviderProbe,
	ProviderProbeInput,
	ProviderSnapshot,
} from "../../shared/types.ts";
import {
	describeProviders,
	probeProvider,
	removeProvider,
	saveProvider,
	saveProviderKey,
	signOutProvider,
	syncProviderModels,
} from "../providers/index.ts";
import type { BridgeContext, BridgeRequest } from "./context.ts";
import { bootstrap, type RawModel, type RawSessionState } from "./session.ts";

/** Validates the provider payload at the wire boundary; the file rules live in `providers.ts`. */
function toProviderInput(body: Record<string, unknown>): ProviderInput {
	const models = Array.isArray(body.models) ? body.models : [];
	return {
		id: typeof body.id === "string" ? body.id : "",
		...(typeof body.name === "string" ? { name: body.name } : {}),
		baseUrl: typeof body.baseUrl === "string" ? body.baseUrl : "",
		api: typeof body.api === "string" ? body.api : "",
		...(typeof body.apiKey === "string" ? { apiKey: body.apiKey } : {}),
		models: models.map((item: unknown) => {
			if (typeof item !== "object" || item === null) return { id: "" };
			const record = item as Record<string, unknown>;
			return {
				id: typeof record.id === "string" ? record.id : "",
				...(typeof record.name === "string" ? { name: record.name } : {}),
				...(typeof record.contextWindow === "number" ? { contextWindow: record.contextWindow } : {}),
				...(typeof record.maxTokens === "number" ? { maxTokens: record.maxTokens } : {}),
				...(record.reasoning === true ? { reasoning: true } : {}),
				...(record.image === true ? { image: true } : {}),
			};
		}),
	};
}

/** Providers and their keys; the session's pi process supplies what it actually loaded. */
export async function providers(
	context: BridgeContext,
	request: BridgeRequest,
): Promise<ProviderSnapshot> {
	const entry = context.pool.get(request.session);
	const live =
		entry === undefined
			? []
			: await entry.pi
					.send<{ models: RawModel[] }>({ type: "get_available_models" })
					.then((payload) => payload.models.map((model) => ({ provider: model.provider })))
					.catch(() => []);
	return describeProviders(context.config.agentDir, live);
}

/**
 * A provider write is a change to shared files, so every tab hears about it.
 *
 * `config_changed` is a declared frame that nothing emitted: saving a provider in one tab left
 * another showing the old catalogue, credential state and model list until it was reopened.
 */
function announceConfigChanged(context: BridgeContext): void {
	context.pool.notify({ type: "config_changed" });
}

export async function saveProviderConfig(
	context: BridgeContext,
	request: BridgeRequest,
): Promise<ProviderSnapshot> {
	await saveProvider(context.config.agentDir, toProviderInput(request.body));
	announceConfigChanged(context);
	return providers(context, request);
}

export async function removeProviderConfig(
	context: BridgeContext,
	request: BridgeRequest,
): Promise<ProviderSnapshot> {
	await removeProvider(context.config.agentDir, typeof request.body.id === "string" ? request.body.id : "");
	announceConfigChanged(context);
	return providers(context, request);
}

/** Writes or clears an `auth.json` credential; `clear: true` removes it. */
export async function saveProviderKeyConfig(
	context: BridgeContext,
	request: BridgeRequest,
): Promise<ProviderSnapshot> {
	const provider = typeof request.body.provider === "string" ? request.body.provider : "";
	const clear = request.body.clear === true;
	const key = typeof request.body.key === "string" ? request.body.key : "";
	await saveProviderKey(context.config.agentDir, provider, clear ? null : key);
	announceConfigChanged(context);
	return providers(context, request);
}

/** Removes an `auth.json` credential, including an account login. */
export async function signOutProviderConfig(
	context: BridgeContext,
	request: BridgeRequest,
): Promise<ProviderSnapshot> {
	const provider = typeof request.body.provider === "string" ? request.body.provider : "";
	await signOutProvider(context.config.agentDir, provider);
	announceConfigChanged(context);
	return providers(context, request);
}

export async function syncProviderModelsConfig(context: BridgeContext): Promise<{ changed: boolean }> {
	const changed = await syncProviderModels(context.config.agentDir);
	if (changed) announceConfigChanged(context);
	return { changed };
}

/** One read-only reachability check against a saved provider's `baseUrl`. */
export async function probeProviderConfig(
	context: BridgeContext,
	request: BridgeRequest,
): Promise<ProviderProbe> {
	const input: ProviderProbeInput = {
		provider: typeof request.body.provider === "string" ? request.body.provider : "",
		...(typeof request.body.baseUrl === "string" ? { baseUrl: request.body.baseUrl } : {}),
		...(typeof request.body.api === "string" ? { api: request.body.api } : {}),
		...(typeof request.body.apiKey === "string" ? { apiKey: request.body.apiKey } : {}),
	};
	return probeProvider(context.config.agentDir, input);
}

/**
 * Restarts the session's pi process so it re-reads `models.json` and `auth.json`,
 * then puts the model and thinking level back. A restart drops the child's memory,
 * and nothing else: the session is on disk and comes back through `--session`.
 */
export async function reloadModels(
	context: BridgeContext,
	request: BridgeRequest,
): Promise<BootstrapPayload> {
	const entry = await context.pool.open(request.cwd, request.session);
	const before = await entry.pi.send<RawSessionState>({ type: "get_state" });
	await context.pool.close(entry.sessionFile);
	const fresh = await context.pool.open(entry.cwd, entry.sessionFile);

	if (before.model !== undefined) {
		await fresh.pi
			.send({ type: "set_model", provider: before.model.provider, modelId: before.model.id })
			.catch(() => undefined);
	}
	await fresh.pi.send({ type: "set_thinking_level", level: before.thinkingLevel }).catch(() => undefined);

	return bootstrap(context, fresh.cwd, fresh.sessionFile);
}
