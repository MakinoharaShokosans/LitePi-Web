/**
 * What the draft is asking for while it is being typed: the `/command` or `@file` token at
 * the end of it, the rows that token matches, and the edit that accepting a row makes.
 *
 * No React in here: the shell holds the draft, these functions say what it shows and what
 * the next draft is.
 */

import type { CommandInfo, FileEntry } from "../../../api/types.ts";
import { LOCAL_COMMANDS } from "./commands.ts";

export interface SlashCandidate {
	key: string;
	label: string;
	description: string;
}

export interface MentionCandidate {
	path: string;
	label: string;
	isDir: boolean;
}

/** Rows that fit above the field without covering it; the lists stop here. */
const MAX_COMMAND_ROWS = 7;
const MAX_MENTION_ROWS = 8;

/** The `@` list is fetched once per workspace and reused for the following keystrokes. */
export const FILE_CACHE_MS = 15_000;

/**
 * One open completion list as the field and its popover see it. Both components read the
 * same object, so the row highlighted by a keystroke is the row a click would take.
 */
export interface ComposerCompletion {
	commands: SlashCandidate[];
	commandIndex: number;
	mentions: MentionCandidate[];
	mentionIndex: number;
	/** Moves the highlight in whichever list is open. */
	step: (delta: 1 | -1) => void;
	acceptCommand: (index: number) => void;
	acceptMention: (index: number) => void;
	inlineMention: (index: number) => void;
	dismiss: () => void;
}

export function slashQuery(draft: string): string | undefined {
	if (!draft.startsWith("/")) return undefined;
	const rest = draft.slice(1);
	return /\s/.test(rest) ? undefined : rest.toLowerCase();
}

/** The `@token` being typed at the end of the draft, if any. */
export function mentionQuery(draft: string): string | undefined {
	const match = /(?:^|\s)@([^\s@]*)$/.exec(draft);
	return match?.[1]?.toLowerCase();
}

/** Matches a path by prefix on any segment, or by subsequence for short queries. */
function matchPath(path: string, query: string): boolean {
	if (query.length === 0) return true;
	const lower = path.toLowerCase();
	if (lower.includes(query)) return true;
	let cursor = 0;
	for (const character of lower) {
		if (character === query[cursor]) cursor += 1;
		if (cursor === query.length) return true;
	}
	return false;
}

/** The `/` rows for `query`: the console's own commands first, then the ones pi reports. */
export function buildSlashCandidates(
	commands: CommandInfo[],
	query: string | undefined,
	dismissed: boolean,
): SlashCandidate[] {
	if (query === undefined || dismissed) return [];
	const local = LOCAL_COMMANDS.map((command) => ({
		key: command.name,
		label: `/${command.name}`,
		description: command.description ?? "",
	}));
	const remote = commands
		.filter((command) => !LOCAL_COMMANDS.some((known) => known.name === command.name))
		.map((command) => ({
			key: command.name,
			label: `/${command.name}`,
			description: `${command.description ?? ""}${command.source === "skill" ? " · skill" : ""}`,
		}));
	const all = [...local, ...remote];
	const filtered =
		query.length === 0
			? all
			: all.filter(
				(candidate) => candidate.key.startsWith(query) || candidate.description.toLowerCase().includes(query),
			);
	return filtered.slice(0, MAX_COMMAND_ROWS);
}

/** The `@` rows for `mention`, matched against the workspace listing. */
export function buildMentionCandidates(
	files: FileEntry[],
	mention: string | undefined,
	dismissed: boolean,
): MentionCandidate[] {
	if (mention === undefined || dismissed) return [];
	return files
		.filter((entry) => matchPath(entry.path, mention))
		.slice(0, MAX_MENTION_ROWS)
		.map((entry) => ({
			path: entry.path,
			label: entry.isDir ? `@${entry.path}/` : `@${entry.path}`,
			isDir: entry.isDir,
		}));
}

/** Appends `token` after a space so it starts a fresh command or mention. */
export function withInsertedToken(draft: string, token: string): string {
	const needsSpace = draft.length > 0 && !/\s$/.test(draft);
	return needsSpace ? `${draft} ${token}` : `${draft}${token}`;
}

/** Drops the `@token` a file was inlined from, so it is not sent twice. */
export function withoutMentionToken(draft: string): string {
	return draft.replace(/@([^\s@]*)$/, "").replace(/\s+$/, "");
}

/** Puts the accepted path in place of the `@token` it was chosen from. */
export function withAcceptedMention(draft: string, candidate: MentionCandidate): string {
	const trailing = candidate.isDir ? "/" : " ";
	return draft.replace(/@([^\s@]*)$/, `@${candidate.path}${trailing}`);
}
