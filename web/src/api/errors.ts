/**
 * The errors the browser transport raises. `client.ts` re-exports them, so importing
 * them from there keeps working.
 */

/** The bridge answered 401: the cookie is gone or was never given. */
export class UnauthorizedError extends Error {
	constructor() {
		super("unauthorized");
		this.name = "UnauthorizedError";
	}
}

/**
 * What a failure says, for a card that has to name a reason even when there is none.
 *
 * A rejected request, a refused socket and a pi process that exited all arrive here as
 * `unknown`; the console prints whichever of them carried words, and its own fallback when
 * none did. It used to live in `transcript/turns.ts`, where the store had to reach into the
 * turn model to format a transport error.
 */
export function errorMessage(error: unknown, fallback: string): string {
	if (error instanceof Error && error.message.trim().length > 0) return error.message;
	if (typeof error === "string" && error.trim().length > 0) return error;
	return fallback;
}
