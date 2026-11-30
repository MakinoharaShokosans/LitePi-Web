/**
 * Paging a transcript for the console: one page of messages plus the compaction seams that
 * belong to it.
 */

import type { CompactionRecord, MessagePage } from "../../shared/types.ts";
import type { SessionTranscript, TranscriptCompaction } from "./transcript.ts";

/** A compaction seam as the console receives it; its position stays behind. */
function compactionRecordOf(seam: TranscriptCompaction): CompactionRecord {
	return {
		at: seam.at,
		summary: seam.summary,
		...(seam.tokensBefore !== undefined ? { tokensBefore: seam.tokensBefore } : {}),
	};
}

/**
 * One page of a transcript, ending just before `end` and `limit` messages long.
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
export function transcriptPage(transcript: SessionTranscript, end: number, limit: number): MessagePage {
	const total = transcript.messages.length;
	const clampedEnd = Math.min(Math.max(Math.trunc(end), 0), total);
	const start = Math.max(0, clampedEnd - Math.max(1, Math.trunc(limit)));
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
