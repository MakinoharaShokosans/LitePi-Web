/**
 * The demo's provider list, the catalog the bridge would derive from it, and the edits the
 * provider editor makes. Nothing here touches disk: saving a provider replaces one entry.
 */

import type {
	ProviderCatalogEntry,
	ProviderInput,
	ProviderProbe,
	ProviderSnapshot,
	ProviderView,
} from "../types.ts";

const DEMO_PROVIDERS: ProviderView[] = [
	{
		id: "anthropic",
		name: "Anthropic",
		models: [{ id: "claude-sonnet-4-5", name: "Claude Sonnet 4.5", contextWindow: 200000 }],
		credential: "auth",
		builtin: true,
		oauth: true,
		oauthCredential: false,
		env: ["ANTHROPIC_API_KEY"],
		fromConfig: false,
		liveModels: 1,
	},
	{
		id: "demo-endpoint",
		name: "演示兼容端点",
		baseUrl: "https://api.example.com/v1",
		api: "openai-completions",
		models: [{ id: "demo-model", name: "Demo Model", contextWindow: 128000 }],
		credential: null,
		builtin: false,
		oauth: false,
		oauthCredential: false,
		env: [],
		fromConfig: true,
		liveModels: 0,
	},
];

/** The catalog sorts connected providers first, the way the bridge does. */
function providerSnapshot(providers: ProviderView[]): ProviderSnapshot {
	const catalog: ProviderCatalogEntry[] = providers
		.map((provider) => ({
			id: provider.id,
			name: provider.name ?? provider.id,
			credential: provider.credential,
			oauthCredential: provider.credential === "auth" && provider.oauth,
			builtin: provider.builtin,
			oauth: provider.oauth,
			env: provider.env,
		}))
		.sort((left, right) => Number(right.credential !== null) - Number(left.credential !== null));
	return {
		modelsFile: "~/.pi/agent/models.json",
		authFile: "~/.pi/agent/auth.json",
		providers,
		catalog,
	};
}

/** Saving a provider replaces its entry; an untouched key keeps the stored credential. */
function withSavedProvider(providers: ProviderView[], input: ProviderInput): ProviderView[] {
	const before = providers.find((provider) => provider.id === input.id);
	const credential: ProviderView["credential"] =
		input.apiKey === undefined ? (before?.credential ?? null) : input.apiKey.length > 0 ? "config" : null;
	return [
		...providers.filter((provider) => provider.id !== input.id),
		{
			id: input.id,
			...(input.name === undefined ? {} : { name: input.name }),
			baseUrl: input.baseUrl,
			api: input.api,
			models: input.models.map((model) => ({
				id: model.id,
				...(model.name === undefined ? {} : { name: model.name }),
				...(model.contextWindow === undefined ? {} : { contextWindow: model.contextWindow }),
			})),
			credential,
			builtin: false,
			oauthCredential: false,
			oauth: false,
			env: [],
			fromConfig: true,
			liveModels: before?.liveModels ?? 0,
		},
	];
}

function withoutProvider(providers: ProviderView[], id: string): ProviderView[] {
	return providers.filter((provider) => provider.id !== id);
}

function withProviderKey(providers: ProviderView[], provider: string, key: string | null): ProviderView[] {
	return providers.map((entry) =>
		entry.id === provider ? { ...entry, credential: key !== null ? "auth" : null } : entry,
	);
}

function withoutAuthCredential(providers: ProviderView[], provider: string): ProviderView[] {
	return providers.map((entry) =>
		entry.id === provider && entry.credential === "auth" ? { ...entry, credential: null } : entry,
	);
}

function probeProvider(providers: ProviderView[], provider: string): ProviderProbe {
	const known = providers.some((entry) => entry.id === provider);
	return known
		? { ok: true, status: 200, detail: "HTTP 200 · 12 个模型（演示）", ms: 128 }
		: { ok: false, detail: "演示模式：未知供应商", ms: 0 };
}

/** The demo's provider list: in-memory only, and each edit answers with the new catalog. */
export class DemoProviders {
	private providers: ProviderView[] = DEMO_PROVIDERS;

	snapshot(): ProviderSnapshot {
		return providerSnapshot(this.providers);
	}

	probe(provider: string): ProviderProbe {
		return probeProvider(this.providers, provider);
	}

	save(input: ProviderInput): ProviderSnapshot {
		this.providers = withSavedProvider(this.providers, input);
		return this.snapshot();
	}

	remove(id: string): ProviderSnapshot {
		this.providers = withoutProvider(this.providers, id);
		return this.snapshot();
	}

	setKey(provider: string, key: string | null): ProviderSnapshot {
		this.providers = withProviderKey(this.providers, provider, key);
		return this.snapshot();
	}

	signOut(provider: string): ProviderSnapshot {
		this.providers = withoutAuthCredential(this.providers, provider);
		return this.snapshot();
	}
}
