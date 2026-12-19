/**
 * The numbers both sides must agree on.
 *
 * Everything else under `shared/` is a shape. These are the sizes: a page of transcript, the
 * window of turns the console keeps, the images and the files one prompt may carry. They live
 * here because both halves enforce them — the bridge refuses past the cap, the composer stops
 * offering at it — and two copies of "eight" are two chances to disagree.
 *
 * A value here is a wire contract like any type: changing one changes what the other half
 * accepts, which is why the console reads them through `web/src/api/constants.ts` rather than
 * hard-coding its own.
 */

/**
 * Top-level turns one page carries. Older ones come from another page.
 *
 * The unit is the turn, not the message: a page cut by message count lands in the middle of a
 * turn, and one long turn is thirty messages of tool calls.
 */
export const TURNS_PER_PAGE = 5;

/**
 * The newest turns the console keeps in memory, and therefore on screen.
 *
 * The reducer exports this legacy protocol size for callers that still import it; the transcript
 * view uses its own ten-turn presentation window and never trims state.
 */
export const MAX_TURNS = TURNS_PER_PAGE;

/** Images one prompt may carry. The bridge refuses a longer list. */
export const MAX_IMAGES = 8;

/** Workspace files one prompt may inline, each already size-capped by the bridge. */
export const MAX_INLINED_FILES = 8;
