/**
 * pi's built-in providers: ids, display names, environment variables and whether the
 * provider supports an account (OAuth) login.
 *
 * The table itself lives in `catalog.generated.ts`, generated from pi's provider
 * definitions because the bridge must not import pi's modules. Re-run
 * `npm run generate-catalog` when pi gains or renames a provider; `npm run check` fails
 * while the checked-in copy is stale.
 *
 * Drift only costs a stale label: the panel merges this table with `models.json` and
 * `auth.json`, so an unknown id still works as a custom provider.
 */

import { BUILTIN_PROVIDERS } from "./catalog.generated.ts";

export interface BuiltinProvider {
	id: string;
	name: string;
	/** Environment variables pi reads a key from, in the order pi tries them. */
	env: string[];
	/** True when `pi auth login` can sign in with an account. */
	oauth: boolean;
}

export { BUILTIN_PROVIDERS };

const BY_ID = new Map(BUILTIN_PROVIDERS.map((provider) => [provider.id, provider]));

export function builtinProvider(id: string): BuiltinProvider | undefined {
	return BY_ID.get(id);
}