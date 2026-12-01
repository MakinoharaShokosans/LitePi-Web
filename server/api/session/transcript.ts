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

/** A whole number from a query parameter, or undefined when the request did not carry one. */
function wholeNumber(name: string, value: unknown): number | undefined {
	if (value === undefined || value === "") return undefined;
	const parsed = Number(typeof value === "number" ? value : String(value));
	if (!Number.isInteger(parsed)) throw HttpError.badRequest(`${name} must be a whole number`);
	return parsed;
}

/**
 * `GET /api/messages?before=&limit=`: one older page of the painted session, read from its file.
 *
 * `before` is the offset of the first message already on screen, so it has to land inside the
 * transcript. A page ending past the end would hand the client back the messages it already
 * has, and it would prepend them a second time; a value that is not a whole number is a typo.
 * Both are the requester's mistake, so both are 400 rather than a silent default. Anything
 * left out keeps the documented default: the newest page of the default size.
 */
export async function messagePage(
	context: BridgeContext,
	request: BridgeRequest,
): Promise<MessagePage> {
	const transcript = request.session === undefined
		? null
		: await readTranscript(context.config.agentDir, request.session);
	if (transcript === null) return { messages: [], compactions: [], hasMore: false, oldestOffset: 0, turnOffset: 0 };

	const total = transcript.messages.length;
	const before = wholeNumber("before", request.body.before);
	const limit = wholeNumber("limit", request.body.limit);
	if (before !== undefined && (before < 0 || before > total)) {
		throw HttpError.badRequest(`before must be between 0 and ${total}`);
	}
	if (limit !== undefined && limit < 1) throw HttpError.badRequest("limit must be at least 1");

	// No `before` means the newest page, which is what the contract above promises. Passing 0
	// asked for the page ending at the first message, which is a page with nothing in it.
	return transcriptPage(transcript, before ?? total, Math.min(limit ?? PAGE_SIZE, MAX_PAGE_SIZE));
}
