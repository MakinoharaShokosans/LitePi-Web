/** What the bridge reads straight off a session file: whether it exists, and one older page. */
import { access } from "node:fs/promises";
import type { MessagePage } from "../../../shared/types.ts";
import { HttpError } from "../../http-error.ts";
import { readTranscript, transcriptPage } from "../../sessions.ts";
import type { BridgeContext, BridgeRequest } from "../context.ts";

/** Messages one bootstrap or one `/api/messages` page carries; older ones are paged. */
export const PAGE_SIZE = 30;
const MAX_PAGE_SIZE = 100;

/** True when the session already has a file on disk; a session pi has not written one has none. */
export async function hasSessionFile(path: string): Promise<boolean> {
	return access(path).then(
		() => true,
		() => false,
	);
}

/** A session with neither a process nor a file has nothing a rename could write to. */
export async function requireSessionFile(path: string): Promise<void> {
	if (!(await hasSessionFile(path))) {
		throw HttpError.notFound("this session has no file yet: it is written by the first message");
	}
}

/** A message offset from a query parameter; anything unusable means "the newest page". */
function offsetOf(value: unknown): number {
	const parsed = typeof value === "number" ? value : Number.parseInt(String(value ?? ""), 10);
	return Number.isFinite(parsed) && parsed > 0 ? Math.trunc(parsed) : 0;
}

/** A page size from a query parameter, clamped so one request cannot ask for everything. */
function pageSizeOf(value: unknown): number {
	const parsed = typeof value === "number" ? value : Number.parseInt(String(value ?? ""), 10);
	if (!Number.isFinite(parsed) || parsed < 1) return PAGE_SIZE;
	return Math.min(Math.trunc(parsed), MAX_PAGE_SIZE);
}

/** `GET /api/messages?before=&limit=`: a page of the painted session, read from its file. */
/** One older page of a conversation; the session file is the source, not the process. */
export async function messagePage(
	context: BridgeContext,
	request: BridgeRequest,
): Promise<MessagePage> {
	const transcript = request.session === undefined
		? null
		: await readTranscript(context.config.agentDir, request.session);
	if (transcript === null) return { messages: [], compactions: [], hasMore: false, oldestOffset: 0, turnOffset: 0 };
	return transcriptPage(transcript, offsetOf(request.body.before), pageSizeOf(request.body.limit));
}
