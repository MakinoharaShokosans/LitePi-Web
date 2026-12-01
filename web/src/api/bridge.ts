/**
 * The bridge's transport core: the JSON fetch wrapper and its error mapping, the workspace
 * and session every call is scoped to, and the event stream the console paints from.
 *
 * The request table in `bridge-requests.ts` sees this through `RequestCore`: it can build a
 * path, read the session header and send a body, and nothing else.
 */

import { UnauthorizedError } from "./errors.ts";
import type { BridgeEvent, PiEvent } from "./types.ts";

/**
 * How long one JSON request may take.
 *
 * The bridge stops waiting on pi after 120 seconds, so nothing it answers can honestly take
 * longer; 130 is that budget with room for the answer to travel. Without it a request to a
 * bridge that stopped answering never settled at all, and the panel that sent it stayed in
 * its spinner with nothing to report.
 */
const REQUEST_TIMEOUT_MS = 130_000;

/** A helper for the bridge's JSON responses. */
export async function fetchJson<T>(path: string, init?: RequestInit): Promise<T> {
	let response: Response;
	try {
		response = await fetch(path, { ...init, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
	} catch (error) {
		if (error instanceof DOMException && error.name === "TimeoutError") {
			throw new Error(`the bridge did not answer ${path} within ${REQUEST_TIMEOUT_MS / 1000}s`);
		}
		throw error;
	}
	if (response.status === 401) throw new UnauthorizedError();
	if (!response.ok) {
		let message = `HTTP ${response.status} on ${path}`;
		try {
			const body = (await response.json()) as { error?: unknown };
			if (typeof body.error === "string" && body.error.length > 0) message = body.error;
		} catch {
			// Non-JSON error body; keep the HTTP status message.
		}
		throw new Error(message);
	}
	return (await response.json()) as T;
}

/** A JSON POST, with the headers a call already carries. */
export function postJson<T>(path: string, body: unknown, headers?: Record<string, string>): Promise<T> {
	return fetchJson<T>(path, {
		method: "POST",
		headers: { "Content-Type": "application/json", ...headers },
		body: JSON.stringify(body),
	});
}

/**
 * What one request method may use: the active workspace and session, plus the two JSON
 * verbs that carry them.
 */
export interface RequestCore {
	/** The workspace every scoped call acts on, or null before the app chose one. */
	readonly workspace: string | null;
	/**
	 * The session every call carries. It is a header rather than a body field so the
	 * bridge resolves it in one place, for reads and writes alike.
	 *
	 * Percent-encoded because header values are ISO-8859-1 and a path may be any
	 * Unicode the file system allows.
	 */
	headers(): Record<string, string>;
	/** Appends the active workspace to a GET path. */
	scoped(path: string): string;
	/** A GET carrying the session header. */
	get<T>(path: string): Promise<T>;
	/** A POST whose body gained the active workspace. */
	post<T>(path: string, body: Record<string, unknown>): Promise<T>;
}

/**
 * One bridge connection: which workspace and session later calls mean, the verbs that
 * carry them, and the frame stream.
 */
export class BridgeCore implements RequestCore {
	private cwd: string | null = null;
	private session: string | null = null;

	setWorkspace(cwd: string | null): void {
		this.cwd = cwd;
	}

	setSession(sessionFile: string | null): void {
		this.session = sessionFile;
	}

	get workspace(): string | null {
		return this.cwd;
	}

	headers(): Record<string, string> {
		return this.session === null ? {} : { "X-Pi-Session": encodeURIComponent(this.session) };
	}

	/**
	 * The path with the active workspace attached.
	 *
	 * The workspace is a second query parameter, not the first: `/api/messages` brings its own
	 * `before`/`limit`, and assuming the `?` was ours turned that URL into
	 * `/api/messages&before=30&limit=30` whenever no workspace was selected.
	 */
	scoped(path: string): string {
		if (this.cwd === null) return path;
		const separator = path.includes("?") ? "&" : "?";
		return `${path}${separator}cwd=${encodeURIComponent(this.cwd)}`;
	}

	get<T>(path: string): Promise<T> {
		return fetchJson<T>(this.scoped(path), { headers: this.headers() });
	}

	post<T>(path: string, body: Record<string, unknown>): Promise<T> {
		return postJson<T>(path, this.withCwd(body), this.headers());
	}

	/** Adds the active workspace to a POST body. */
	private withCwd(body: Record<string, unknown>): Record<string, unknown> {
		return this.cwd === null ? body : { ...body, cwd: this.cwd };
	}

	subscribe(
		onEvent: (event: PiEvent | BridgeEvent, workspace?: string, session?: string) => void,
		onLink?: (up: boolean) => void,
	): () => void {
		const source = new EventSource("/api/events");
		// EventSource reconnects by itself; the browser must still say when the link is down.
		source.onopen = () => onLink?.(true);
		source.onerror = () => onLink?.(false);
		source.onmessage = (frame) => {
			try {
				const raw: unknown = JSON.parse(frame.data);
				if (typeof raw !== "object" || raw === null) return;
				const record = raw as { type?: unknown; workspace?: unknown; session?: unknown };
				if (typeof record.type !== "string") return;
				// pi controls the session frames; the bridge adds its own tagged bookkeeping frames.
				const workspace = typeof record.workspace === "string" ? record.workspace : undefined;
				const session = typeof record.session === "string" ? record.session : undefined;
				onEvent(raw as PiEvent | BridgeEvent, workspace, session);
			} catch {
				// A malformed frame is not worth tearing the stream down for.
			}
		};
		return () => source.close();
	}
}
