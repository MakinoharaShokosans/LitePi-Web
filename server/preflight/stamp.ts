/**
 * The timestamp both a prune and a quarantine write into the file system: the trash folder of
 * moved session files, the suffix of a corrupt state file.
 */

/** A stamp that sorts lexicographically and is safe as a directory name. */
export function stamp(now: Date): string {
	return now.toISOString().replace(/[:.]/g, "-").replace("Z", "");
}
