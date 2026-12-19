/**
 * pi's own configuration as the console reads and writes it: `settings.json` through
 * descriptors, the providers of `models.json` and `auth.json`, the project's `.pi` files,
 * the MCP servers, and the skills either side contributes.
 *
 * The bridge owns most of these tables (`server/settings.ts`, `server/providers.ts`); the
 * browser only paints them, and secrets travel one way, so a view carries names, not keys.
 */

/** Cost in USD per million tokens, as `models.json` records it. */
export interface ModelCostInput {
	input?: number;
	output?: number;
	cacheRead?: number;
	cacheWrite?: number;
}

/** One model row of a provider in `models.json`, as the settings panel edits it. */
export interface ProviderModelInput {
	id: string;
	name?: string;
	contextWindow?: number;
	maxTokens?: number;
	reasoning?: boolean;
	image?: boolean;
	cost?: ModelCostInput;
	/** Merged into every request body; OpenAI-compatible APIs only. */
	samplingParams?: Record<string, unknown>;
}

/**
 * A field-wise change to a model pi already ships (`modelOverrides.<id>`).
 *
 * Object fields merge with the model's own value, so an override that names only
 * `cost.input` keeps the rest of the price; everything else replaces what was there.
 */
export interface ModelOverrideInput {
	id: string;
	name?: string;
	reasoning?: boolean;
	contextWindow?: number;
	maxTokens?: number;
	cost?: ModelCostInput;
	samplingParams?: Record<string, unknown>;
	/** Provider value per thinking level; `null` hides the level. */
	thinkingLevelMap?: Record<string, string | null>;
}

/** What the settings panel writes for one provider; `apiKey` omitted keeps the stored one. */
export interface ProviderInput {
	id: string;
	name?: string;
	baseUrl: string;
	api: string;
	/** Empty string clears the stored key; `undefined` keeps it. */
	apiKey?: string;
	/** Extra request headers; values resolve like `apiKey` (`$NAME`, `!command`). */
	headers?: Record<string, string>;
	/** Provider compatibility overrides, passed through as written. */
	compat?: Record<string, unknown>;
	/** Send the resolved key as `Authorization: Bearer`. */
	authHeader?: boolean;
	/** The Radius account flow; needs a baseUrl. */
	oauth?: "radius";
	models: ProviderModelInput[];
	/** Overrides for models the provider declares, or that pi ships. */
	modelOverrides?: ModelOverrideInput[];
}

/** A provider as the settings panel lists it. Keys are never included. */
export interface ProviderView {
	id: string;
	name?: string;
	baseUrl?: string;
	api?: string;
	models: {
		id: string;
		name?: string;
		contextWindow?: number;
		maxTokens?: number;
		reasoning?: boolean;
		/** True when the entry accepts image input. */
		image?: boolean;
		cost?: ModelCostInput;
		/** Names of the sampling-parameter keys, never their values. */
		samplingParams?: string[];
	}[];
	/** Header names only: a value may hold a key, and keys travel one way. */
	headers?: string[];
	/** Compatibility keys set for this provider. */
	compat?: string[];
	authHeader?: boolean;
	/** Which fields each `modelOverrides` entry sets. */
	modelOverrides?: { id: string; fields: string[] }[];
	/** Where a usable credential comes from; `null` means the provider is not configured. */
	credential: CredentialSource;
	/** True when pi ships this provider, so it needs no `models.json` entry. */
	builtin: boolean;
	/** True when pi can sign in to it with an account instead of an API key. */
	oauth: boolean;
	/** True when the stored `auth.json` credential is an account login, not an API key. */
	oauthCredential: boolean;
	/** Environment variables pi reads a key from; names only, never values. */
	env: string[];
	/** True when `models.json` defines it, so the panel may edit or remove it. */
	fromConfig: boolean;
	/** Models pi currently reports for this provider; 0 means pi does not see it. */
	liveModels: number;
}

/**
 * `config`: a key written in `models.json`; `auth`: a credential in `auth.json`;
 * `env`: an environment variable of the bridge, which pi inherits.
 */
export type CredentialSource = "config" | "auth" | "env" | null;

/** One row of the provider picker: every provider pi knows, configured or not. */
export interface ProviderCatalogEntry {
	id: string;
	name: string;
	credential: CredentialSource;
	/** True for the account-login kind of credential in `auth.json`. */
	oauthCredential: boolean;
	builtin: boolean;
	oauth: boolean;
	env: string[];
}

/** Result of one reachability probe against a configured provider's `baseUrl`. */
export interface ProviderProbeInput {
	provider: string;
	baseUrl?: string;
	api?: string;
	apiKey?: string;
}

export interface ProviderProbe {
	ok: boolean;
	/** One line for the panel: status, model count, or the failure reason. */
	detail: string;
	/** Model IDs and names exactly as returned by the endpoint; no inferred metadata. */
	models?: { id: string; name?: string }[];
	status?: number;
	ms: number;
}

export interface ProviderSnapshot {
	modelsFile: string;
	authFile: string;
	providers: ProviderView[];
	/** Every provider the picker offers: pi's built-ins plus `models.json` entries. */
	catalog: ProviderCatalogEntry[];
}

// ---------------------------------------------------------------------------
// Settings (`settings.json`, `mcp.json`, the project's `.pi`, prompt files)
// ---------------------------------------------------------------------------

/** Which `settings.json` a dialog is looking at: the agent directory or a project's `.pi`. */
export type SettingScope = "agent" | "project";

/** How a field is edited: a switch, a number, one of a fixed set, text, or a list of text. */
export type SettingKind = "boolean" | "number" | "string" | "enum" | "string-list";

/** Sections of the settings dialog, in the order they are painted. */
export type SettingGroup =
	| "model"
	| "interaction"
	| "tools"
	| "compaction"
	| "network"
	| "shell"
	| "resources";

/**
 * One editable field of pi's `settings.json`.
 *
 * The bridge owns this table (`server/settings.ts`), not the browser: what pi accepts is
 * pi's business, and a field the console does not list is left exactly as it was found.
 */
export interface SettingField {
	/** Dotted path in the file, e.g. `retry.maxRetries`. */
	path: string;
	group: SettingGroup;
	/** Label for the dialog, in the UI's language. */
	label: string;
	/** One line of why, shown under the control. */
	hint?: string;
	kind: SettingKind;
	/** Allowed values for `enum`. */
	options?: string[];
	min?: number;
	max?: number;
	step?: number;
	/** pi ignores this key in a project file; the dialog greys it out there. */
	agentOnly?: boolean;
	/** What the field equals when the file says nothing. */
	default?: unknown;
}

/** A whole `settings.json`, resolved against the descriptors above. */
export interface SettingsSnapshot {
	scope: SettingScope;
	/** Absolute path of the file this snapshot describes. */
	path: string;
	exists: boolean;
	/** Field path → the value in effect (the file's own, or the descriptor's default). */
	values: Record<string, unknown>;
	/** Keys the file holds that the console does not manage, so they are preserved. */
	unknownKeys: string[];
	/** Values in the file that the descriptors reject, with the reason. */
	problems: string[];
	fields: SettingField[];
	schemaUrl: string;
}

/** One MCP server as `mcp.json` declares it. */
export interface McpServerView {
	name: string;
	source: "agent" | "project";
	/** `stdio` when the entry has a command, `http` when it has a URL. */
	transport: "stdio" | "http" | "unknown";
	command?: string;
	url?: string;
	/** False when `extensions` disables `builtin:mcp`, or the project is not trusted. */
	loaded: boolean;
	problems: string[];
}

/** One file of the project's pi configuration, or of the agent directory's prompts. */
export interface ProjectFileView {
	/** File name as pi reads it (`settings.json`, `SYSTEM.md`, …). */
	name: string;
	/** Path relative to where pi looks: `.pi/settings.json`, `prompts/`, … */
	path: string;
	/** Absolute path, for a copy button. */
	absolutePath: string;
	exists: boolean;
	bytes?: number;
	updatedAt?: string;
	/** A directory: `entries` says how many things are in it. */
	entries?: number;
	/** pi skips this file until the project is trusted. */
	protected: boolean;
}

export interface ProjectConfigSnapshot {
	cwd: string;
	/** What `trust.json` says about this directory, walking up to the closest decision. */
	trust: "trusted" | "declined" | "undecided";
	/** Absolute path of the agent directory's `trust.json`. */
	trustFile: string;
	/** The project's `.pi` files. */
	files: ProjectFileView[];
	/** The agent directory's prompt files, which apply in every project. */
	agentFiles: ProjectFileView[];
	mcp: McpServerView[];
	problems: string[];
}

/** Where a skill was found: the agent directory, or the project being worked on. */
export type SkillSource = "agent" | "project";

/**
 * One skill as the console lists it. The description is what pi advertises to the model,
 * which is why an entry without one is worth reporting rather than hiding.
 */
export interface SkillView {
	name: string;
	description: string;
	/** Absolute path of the `SKILL.md` (or the standalone `.md`) this entry came from. */
	path: string;
	source: SkillSource;
	/** True when pi skips it until the project is trusted. */
	protected: boolean;
	bytes: number;
	updatedAt?: string;
	/** Why pi would not load it, in the words of the check that found it. */
	problems: string[];
}
