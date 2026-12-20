/**
 * Paging a transcript for the console: one page of whole turns plus the compaction seams that
 * belong to it.
 *
 * The unit is the top-level turn — the operator's message plus everything the agent did about
 * it, its running commentary and its final answer — because a page cut by message count lands in
 * the middle of one. Thirty messages is one long turn's worth of tool calls, so a console that
 * paged by messages could open a conversation showing a single turn, or half of one; a page that
 * begins mid-turn also made the client invent a turn number for the fragment above it.
 */

import type { CompactionRecord, MessagePage } from "../../shared/types.ts";
import type { SessionTranscript, TranscriptCompaction } from "./transcript.ts";

/** Top-level turns one page carries. Older ones come from another page. */
export { TURNS_PER_PAGE } from "../../shared/constants.ts";
/** More than this asks for the same turns and a longer wait. */
export const MAX_PAGE_TURNS = 20;

/** A compaction seam as the console receives it, with its position in the file's messages. */
function compactionRecordOf(seam: TranscriptCompaction): CompactionRecord {
	return {
		at: seam.at,
		offset: seam.boundary,
		summary: seam.summary,
		...(seam.tokensBefore !== undefined ? { tokensBefore: seam.tokensBefore } : {}),
		...(seam.tokensAfter !== undefined ? { tokensAfter: seam.tokensAfter } : {}),
	};
}

/**
 * Where a page ending at `end` begins: the user message that opens the `turns`-th turn counting
 * back from the end, or the first message when the transcript holds fewer.
 *
 * A page boundary is always a user message, so a page never starts inside a turn — which is also
 * what makes prepending one to the painted page seamless rather than a second numbered turn.
 */
export function pageStart(messages: readonly { role: string }[], end: number, turns: number): number {
	const clampedEnd = Math.min(Math.max(Math.trunc(end), 0), messages.length);
	let seen = 0;
	for (let index = clampedEnd - 1; index >= 0; index -= 1) {
		if (messages[index]?.role !== "user") continue;
		seen += 1;
		if (seen === Math.max(1, Math.trunc(turns))) return index;
	}
	return 0;
}

/**
 * One page of a transcript, ending just before `end` and `turns` whole turns long.
 *
 * Offsets are indices into the file's message entries, so a page fetched with
 * `before: oldestOffset` continues exactly where the painted one began.
 *
 * `turnOffset` says how many user messages came before the page, so the console can number a
 * turn `#26` rather than `#1` just because the page starts there.
 *
 * A compaction belongs to the page that holds the message following it, and to that page
 * only: `boundary` is that message's index, so the seam rides along when
 * `start <= boundary < end`, plus the tail fold at `boundary === total`. The rule used to
 * admit *every* seam in the file to the newest page whenever that page reached the end of
 * the transcript — six folds from six different moments, all handed to a page that held one
 * of their messages, drawn together as one stack under its single turn.
 */
export function transcriptPage(transcript: SessionTranscript, end: number, turns: number): MessagePage {
	const total = transcript.messages.length;
	const clampedEnd = Math.min(Math.max(Math.trunc(end), 0), total);
	const start = pageStart(transcript.messages, clampedEnd, turns);
	// A turn number counts user messages, so the page needs the count it did not paint.
	const turnOffset = transcript.messages.slice(0, start).filter((message) => message.role === "user").length;
	const compactions = transcript.compactions
		// `boundary === start` is the fold immediately above this page's first message, so it
		// rides along; `boundary === total` is the fold that swallowed the tail, and it can
		// only be drawn by the page that reaches the end.
		.filter(
			(seam) =>
				seam.boundary >= start &&
				(seam.boundary < clampedEnd || (clampedEnd === total && seam.boundary === total)),
		)
		.map(compactionRecordOf);
	return {
		messages: transcript.messages.slice(start, clampedEnd),
		compactions,
		hasMore: start > 0,
		oldestOffset: start,
		turnOffset,
	};
}
