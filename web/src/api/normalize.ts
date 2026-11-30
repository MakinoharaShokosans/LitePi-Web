/**
 * Payload normalisers: JSON that arrives from the bridge, the demo transport, or a
 * session file becomes the shapes the console renders. `client.ts` re-exports them,
 * so importing them from there keeps working.
 */

import type { PiMessage } from "./types.ts";

/** Message history arrives as JSON; only the shapes the console renders are kept. */
export function normalizeMessages(raw: unknown): PiMessage[] {
	if (!Array.isArray(raw)) return [];
	const kept: PiMessage[] = [];
	for (const item of raw) {
		if (typeof item !== "object" || item === null) continue;
		const role = (item as { role?: unknown }).role;
		if (
			role === "user" ||
			role === "assistant" ||
			role === "toolResult" ||
			role === "bashExecution"
		) {
			kept.push(item as PiMessage);
		}
	}
	return kept;
}
