/**
 * The credentials `auth.json` holds: the API key one provider keeps, and the removal of a
 * credential whatever its kind.
 *
 * Keys travel one way: a key is written here and never returned to the browser.
 */

import { join } from "node:path";
import { HttpError } from "../http/http-error.ts";
import { readObject, writeObject } from "../fs/json-file.ts";
import { AUTH_FILE, asRecord, requireString, singleLine } from "./config.ts";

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
