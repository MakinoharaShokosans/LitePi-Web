/**
 * The four ways the bridge talks back: a JSON reply, a JSON body, an SSE frame, an SSE feed.
 *
 * These lived inline in `main.ts` next to the route table, which made a 500-line file out of
 * "start the process" plus "write HTTP". Nothing here knows about pi, routes or auth — it is
 * the HTTP plumbing, and the one piece of state it owns is the set of open streams.
 *
 * The stream registry is per-bridge rather than module-level: a factory keeps a test from
 * inheriting the frames another test left open.
 */

import type { IncomingMessage, ServerResponse } from "node:http";
import type { BridgeEvent } from "../../shared/types.ts";
import { HttpError } from "./http-error.ts";

/** Prompts may carry images, so the cap is well above a text-only request. */
const MAX_BODY_BYTES = 16 * 1024 * 1024;

/**
 * How much unread data one tab may hold before it is skipped.
 *
 * A backgrounded tab, a sleeping laptop or a stalled proxy stops reading but keeps the socket
 * open, and every write goes into the bridge's heap: a long turn of token deltas is megabytes.
 * A tab this far behind has already missed the point of the stream — the next frame it can read
 * carries the state, and frames are idempotent updates, not a log it must have in full.
 */
const MAX_STREAM_BACKLOG_BYTES = 4 * 1024 * 1024;

export interface Frames {
	/** Writes one frame to every tab that is keeping up. */
	broadcast(frame: BridgeEvent | Record<string, unknown>): void;
	sendJson(response: ServerResponse, status: number, payload: unknown, headers?: Record<string, string>): void;
	readBody(request: IncomingMessage): Promise<Record<string, unknown>>;
	/** Opens the SSE feed `GET /api/events` answers with. */
	streamEvents(request: IncomingMessage, response: ServerResponse): void;
}

export function createFrames(): Frames {
	/** Open SSE responses; every frame goes to all of them so tabs stay in step. */
	const streams = new Set<ServerResponse>();

	const broadcast = (frame: BridgeEvent | Record<string, unknown>): void => {
		const data = `data: ${JSON.stringify(frame)}\n\n`;
		for (const stream of streams) {
			if (stream.writableLength > MAX_STREAM_BACKLOG_BYTES) continue;
			stream.write(data);
		}
	};

	const sendJson = (
		response: ServerResponse,
		status: number,
		payload: unknown,
		headers: Record<string, string> = {},
	): void => {
		const body = JSON.stringify(payload);
		response.writeHead(status, {
			"Content-Type": "application/json; charset=utf-8",
			"Cache-Control": "no-store",
			...headers,
		});
		response.end(body);
	};

	const readBody = async (request: IncomingMessage): Promise<Record<string, unknown>> => {
		const chunks: Buffer[] = [];
		let size = 0;
		for await (const chunk of request) {
			const buffer = chunk as Buffer;
			size += buffer.length;
			if (size > MAX_BODY_BYTES) throw HttpError.tooLarge("request body too large");
			chunks.push(buffer);
		}
		if (chunks.length === 0) return {};
		const text = Buffer.concat(chunks).toString("utf8").trim();
		if (text.length === 0) return {};
		let parsed: unknown;
		try {
			parsed = JSON.parse(text);
		} catch {
			throw HttpError.badRequest("request body is not valid JSON");
		}
		if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
			throw HttpError.badRequest("request body must be a JSON object");
		}
		return parsed as Record<string, unknown>;
	};

	const streamEvents = (request: IncomingMessage, response: ServerResponse): void => {
		response.writeHead(200, {
			"Content-Type": "text/event-stream; charset=utf-8",
			"Cache-Control": "no-cache, no-transform",
			Connection: "keep-alive",
			"X-Accel-Buffering": "no",
		});
		// push the status line now: an idle stream writes nothing until the first heartbeat, and
		// a browser only fires `open` once it has the headers, which it would otherwise miss for 15s.
		response.flushHeaders();

		streams.add(response);
		const heartbeat = setInterval(() => response.write(": ping\n\n"), 15_000);
		const cleanup = () => {
			clearInterval(heartbeat);
			streams.delete(response);
		};
		request.on("close", cleanup);
		response.on("error", cleanup);
	};

	return { broadcast, sendJson, readBody, streamEvents };
}
