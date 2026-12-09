/**
 * An error the HTTP layer reports with a status of its own.
 *
 * Anything else that escapes a route is a failure of the pi process behind it, which the
 * bridge reports as 502. A request the browser got wrong is not that: the client reads the
 * distinction to decide between retrying and changing the input, and a wrong status hides
 * which one happened.
 */

export class HttpError extends Error {
	readonly status: number;

	constructor(status: number, message: string) {
		super(message);
		this.name = "HttpError";
		this.status = status;
	}

	static badRequest(message: string): HttpError {
		return new HttpError(400, message);
	}

	static refused(message: string): HttpError {
		return new HttpError(403, message);
	}

	static notFound(message: string): HttpError {
		return new HttpError(404, message);
	}

	static conflict(message: string): HttpError {
		return new HttpError(409, message);
	}

	static tooLarge(message: string): HttpError {
		return new HttpError(413, message);
	}
}

/** The status a failed request is reported with: its own if it carries one, 502 otherwise. */
export function statusOf(error: unknown): number {
	return error instanceof HttpError ? error.status : 502;
}
