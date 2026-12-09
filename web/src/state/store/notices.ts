/**
 * The notification list an extension's `notify` writes into.
 *
 * `notify` is fire-and-forget, and the plugins installed alongside this console fire it in
 * bursts — `pi-web-access` in twenty-four places, `pi-mcp-adapter` in eighty-eight. Stacking
 * every one of them covers the transcript they describe, so repeats fold into a count and the
 * list keeps only the newest few.
 */

import type { ExtensionNotice } from "../model/types.ts";

/** At most this many rows on screen at once. */
const MAX_NOTICES = 4;

/**
 * The list with one more notification in it.
 *
 * The same words from the same session are one row with a count: an extension that retried a
 * search three times said one thing three times. A repeat moves to the end, so the newest is
 * always the last row read.
 */
export function foldNotice(notices: ExtensionNotice[], notice: ExtensionNotice): ExtensionNotice[] {
	const same = notices.findIndex(
		(candidate) =>
			candidate.message === notice.message &&
			candidate.notifyType === notice.notifyType &&
			candidate.session === notice.session,
	);
	const folded =
		same === -1
			? [...notices, notice]
			: [
					...notices.slice(0, same),
					...notices.slice(same + 1),
					{ ...notices[same], count: notices[same].count + 1 },
				];
	if (folded.length <= MAX_NOTICES) return folded;
	// A warning is what a reader must not miss, so an info row gives way first.
	const oldestInfo = folded.findIndex(
		(candidate) => candidate.notifyType === undefined || candidate.notifyType === "info",
	);
	return folded.filter((_, index) => index !== (oldestInfo === -1 ? 0 : oldestInfo));
}
