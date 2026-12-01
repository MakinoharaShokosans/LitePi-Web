/**
 * A memo over one session file's parsed form, keyed by the file's own `mtime` and `size`.
 *
 * Both readers of a session file — the transcript the console paints and the summary the
 * sidebar shows — cost one pass over the whole file, and both were being asked for that
 * pass over and over: paging a 34 MB conversation re-parsed all 34 MB for every page, and
 * every bootstrap re-scanned every session on the machine. The stamp is what makes a cache
 * safe here rather than a guess: pi appends to the file while a turn runs, so the stamp
 * changes on every write and a stale entry cannot be served.
 *
 * Least recently used goes first. A miss awaits the same promise another caller may already
 * be holding, so two views opening one session parse it once.
 *
 * The value is shared: every later read of an unchanged file gets the same object, so a caller
 * reads it and does not rewrite it. Paging slices and filters, which copies.
 */

import type { Stats } from "node:fs";
import { stat } from "node:fs/promises";

interface Slot<T> {
	stamp: string;
	value: Promise<T>;
}

export interface FileMemo<T> {
	/** The parsed file, from the memo when `<mtime>:<size>` is unchanged. */
	read(path: string, parse: (path: string, info: Stats) => Promise<T>): Promise<T>;
	/** How many files the memo is holding, for the tests that pin the eviction. */
	readonly size: number;
}

export function createFileMemo<T>(capacity: number): FileMemo<T> {
	const slots = new Map<string, Slot<T>>();

	function keep(path: string, slot: Slot<T>): void {
		// Re-inserting is what makes the order least-recently-used.
		slots.delete(path);
		slots.set(path, slot);
		while (slots.size > capacity) {
			const oldest = slots.keys().next().value;
			if (oldest === undefined || oldest === path) break;
			slots.delete(oldest);
		}
	}

	return {
		get size(): number {
			return slots.size;
		},
		async read(path, parse) {
			const info = await stat(path).catch(() => null);
			// A file that is gone has no stamp to compare, so it is read (and refused) as usual.
			if (info === null) {
				slots.delete(path);
				throw new Error(`no file to read: ${path}`);
			}
			const stamp = `${info.mtimeMs}:${info.size}`;
			const hit = slots.get(path);
			if (hit !== undefined && hit.stamp === stamp) {
				keep(path, hit);
				return hit.value;
			}

			const value = parse(path, info);
			keep(path, { stamp, value });
			try {
				return await value;
			} catch (error) {
				// A failed parse is not a result worth remembering; the next read tries again.
				if (slots.get(path)?.value === value) slots.delete(path);
				throw error;
			}
		},
	};
}

/**
 * Transcripts are large — a 34 MB file parses to thousands of messages — so only a few are
 * worth holding; the summary of the same file is a few hundred bytes, so all of them are.
 */
export const TRANSCRIPT_MEMO_CAPACITY = 3;
export const SUMMARY_MEMO_CAPACITY = 512;
