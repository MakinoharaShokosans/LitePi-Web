/**
 * The console's read of pi's session files: which projects and sessions are on disk, the
 * transcript inside one file, the page of it the console paints, and the writes a rename,
 * fork or delete makes.
 *
 * Depends only on the on-disk session format pi documents (one JSONL header line
 * plus append-only entries), so the bridge never imports coding-agent internals. The reading
 * is split by concern under `server/sessions/` — the line format, discovery and its summary
 * cache, one transcript, paging it, and the files a write may touch. This file is the one
 * specifier every importer uses; it names every exported name explicitly, so a name that is
 * only exported from its own module is not part of the module's surface yet.
 */

export { latestSession, listProjects } from "./sessions/discovery.ts";
export {
	readTranscript,
	type SessionTranscript,
	type TranscriptCompaction,
} from "./sessions/transcript.ts";
export {
	pageStart,
	MAX_PAGE_TURNS,
	transcriptPage,
	TURNS_PER_PAGE,
} from "./sessions/page.ts";
export {
	appendSessionName,
	deleteSessionFile,
	forkSessionFile,
	type ForkedSession,
} from "./sessions/files.ts";
