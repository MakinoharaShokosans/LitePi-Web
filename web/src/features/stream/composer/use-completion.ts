/**
 * The two lists that open over the field: `/` for commands, `@` for files.
 *
 * What is offered is `completion.ts`'s job; this holds what the lists need to remember — which
 * row is highlighted, whether the operator waved the list away, and the workspace's file
 * listing, fetched once and reused for the following keystrokes. It owns no draft of its own:
 * the field is the console's, and every accept writes through `setDraft`.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CommandInfo, FileEntry } from "../../../api/types.ts";
import type { FileListing } from "../../../api/client.ts";
import {
	buildMentionCandidates,
	buildSlashCandidates,
	type ComposerCompletion,
	FILE_CACHE_MS,
	mentionQuery,
	slashQuery,
	withAcceptedMention,
	withInsertedToken,
	withoutMentionToken,
} from "./completion.ts";

export interface CompletionOptions {
	/** The draft as the console holds it: one source for the field, the popover and this. */
	draft: string;
	commands: CommandInfo[];
	/** The workspace whose files `@` offers; `null` before a project is open. */
	cwd: string | null;
	listFiles: () => Promise<FileListing>;
	setDraft: (draft: string) => void;
	/** Attaches a mentioned file. Called before the token leaves the field. */
	onInline: (path: string) => void;
	/** Runs a local slash command; `false` means no local command matched, so pi gets the text. */
	runCommand: (name: string) => boolean;
}

/** The completion the field and the popover share, plus the two moves the field makes. */
export interface CompletionList extends ComposerCompletion {
	/** A keystroke: whatever was waved away is on offer again. */
	reopen: () => void;
	/** Puts a token in the field and leaves the list closed behind it. */
	insert: (token: string) => void;
}

export function useCompletion({
	draft,
	commands,
	cwd,
	listFiles,
	setDraft,
	onInline,
	runCommand,
}: CompletionOptions): CompletionList {
	const [selectedIndex, setSelectedIndex] = useState(0);
	const [dismissed, setDismissed] = useState(false);
	const [files, setFiles] = useState<FileEntry[]>([]);
	const fileCache = useRef<{ cwd: string | null; at: number } | null>(null);

	const query = useMemo(() => slashQuery(draft), [draft]);
	const mention = useMemo(() => (query === undefined ? mentionQuery(draft) : undefined), [query, draft]);

	const candidates = useMemo(() => buildSlashCandidates(commands, query, dismissed), [dismissed, query, commands]);
	const mentionCandidates = useMemo(() => buildMentionCandidates(files, mention, dismissed), [dismissed, files, mention]);

	useEffect(() => {
		setSelectedIndex(0);
	}, [query, mention]);

	// The `@` list is fetched once per workspace and reused for the following keystrokes.
	useEffect(() => {
		if (mention === undefined) return;
		const cached = fileCache.current;
		if (cached !== null && cached.cwd === cwd && Date.now() - cached.at < FILE_CACHE_MS) return;
		let cancelled = false;
		void listFiles().then((listing) => {
			if (cancelled) return;
			fileCache.current = { cwd, at: Date.now() };
			setFiles(listing.files);
		});
		return () => {
			cancelled = true;
		};
	}, [listFiles, mention, cwd]);

	const clamped = candidates.length > 0 ? Math.min(selectedIndex, candidates.length - 1) : 0;
	const mentionClamped = mentionCandidates.length > 0 ? Math.min(selectedIndex, mentionCandidates.length - 1) : 0;

	const inlineMention = useCallback(
		(index: number) => {
			const candidate = mentionCandidates[index];
			if (candidate === undefined || candidate.isDir) return;
			onInline(candidate.path);
			setDraft(withoutMentionToken(draft));
			setDismissed(true);
		},
		[draft, mentionCandidates, onInline, setDraft],
	);

	return {
		commands: candidates,
		commandIndex: clamped,
		mentions: mentionCandidates,
		mentionIndex: mentionClamped,
		step: (delta) => {
			// The two lists never open together, so the open one is whichever has rows.
			const length = mentionCandidates.length > 0 ? mentionCandidates.length : candidates.length;
			setSelectedIndex((previous) => (previous + delta + length) % length);
		},
		acceptCommand: (index) => {
			const candidate = candidates[index];
			if (!candidate) return;
			if (!runCommand(candidate.key)) setDraft(`/${candidate.key} `);
		},
		acceptMention: (index) => {
			const candidate = mentionCandidates[index];
			if (!candidate) return;
			setDraft(withAcceptedMention(draft, candidate));
		},
		inlineMention,
		dismiss: () => setDismissed(true),
		reopen: useCallback(() => setDismissed(false), []),
		insert: useCallback(
			(token: string) => {
				setDraft(withInsertedToken(draft, token));
				setDismissed(false);
			},
			[draft, setDraft],
		),
	};
}
