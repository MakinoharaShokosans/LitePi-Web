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
