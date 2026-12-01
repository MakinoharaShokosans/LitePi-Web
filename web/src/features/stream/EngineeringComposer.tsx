/**
 * The prompt field and everything the prompt carries.
 *
 * The pieces that answer a keystroke or a file live in ./composer, one module per concern:
 * the field and its suggestions, the queued prompts, the attachments, the toolbar. What is
 * left here is the draft state they share and the order a prompt travels through them.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import type { FileEntry, ImageAttachment } from "../../api/types.ts";
import { SvgIcon } from "../../primitives/index.ts";
import { useConsole } from "../../state/console-store.tsx";
import styles from "./EngineeringComposer.module.css";
import {
	imageFiles,
	MAX_ATTACHMENTS,
	mergeAttachments,
	toAttachment,
	withInlinedFile,
	withoutAttachmentAt,
	withoutInlinedFile,
} from "./composer/attachments.ts";
import { runLocalCommand } from "./composer/commands.ts";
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
} from "./composer/completion.ts";
import { ComposerAttachments, ComposerDropZone } from "./composer/ComposerAttachments.tsx";
import { ComposerControls } from "./composer/ComposerControls.tsx";
import { ComposerCompletionPopover, ComposerInput } from "./composer/ComposerInput.tsx";
import { ComposerQueue } from "./composer/ComposerQueue.tsx";

export function EngineeringComposer() {
	const { state, sendPrompt, abortRun, setDraft, newSession, compact, listFiles } = useConsole();
	const [selectedIndex, setSelectedIndex] = useState(0);
	const [dismissed, setDismissed] = useState(false);
	const [attachments, setAttachments] = useState<ImageAttachment[]>([]);
	/** Workspace-relative files the bridge reads and appends, same as `pi @file`. */
	const [inlined, setInlined] = useState<string[]>([]);
	const [notice, setNotice] = useState<string | null>(null);
	const [files, setFiles] = useState<FileEntry[]>([]);
	/** How the next send behaves while a turn runs: queued locally (the default), or steered in. */
	const [queueMode, setQueueMode] = useState<"steer" | "followUp">("followUp");
	const fileCache = useRef<{ cwd: string | null; at: number } | null>(null);
	const textareaRef = useRef<HTMLTextAreaElement | null>(null);

	// The demo transport has no pi behind it: a send replays one scripted turn, so the field
	// stays usable and the hint says what the answer will be.
	const demo = state.connection === "demo";
	const inputHint = demo ? "演示模式：回车重放一段内置脚本回答" : "输入任务，/ 触发命令 · @ 引用文件";

	const query = useMemo(() => slashQuery(state.draft), [state.draft]);
	const mention = useMemo(() => (query === undefined ? mentionQuery(state.draft) : undefined), [query, state.draft]);

	const candidates = useMemo(
		() => buildSlashCandidates(state.commands, query, dismissed),
		[dismissed, query, state.commands],
	);
	const mentionCandidates = useMemo(
		() => buildMentionCandidates(files, mention, dismissed),
		[dismissed, files, mention],
	);

	useEffect(() => {
		setSelectedIndex(0);
	}, [query, mention]);

	// The `@` list is fetched once per workspace and reused for the following keystrokes.
	useEffect(() => {
		if (mention === undefined) return;
		const cwd = state.project?.cwd ?? null;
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
	}, [listFiles, mention, state.project?.cwd]);

	const clamped = candidates.length > 0 ? Math.min(selectedIndex, candidates.length - 1) : 0;
	const mentionClamped = mentionCandidates.length > 0 ? Math.min(selectedIndex, mentionCandidates.length - 1) : 0;

	const addAttachments = async (incoming: File[]) => {
		const images = imageFiles(incoming);
		if (images.length === 0) return;
		const read = await Promise.all(images.map((file) => toAttachment(file)));
		setAttachments((previous) => {
			const { kept, dropped } = mergeAttachments(previous, read);
			if (dropped > 0) setNotice(`最多 ${MAX_ATTACHMENTS} 张图片，已忽略 ${dropped} 张`);
			return kept;
		});
	};

	/** Attaches a file's content and removes the `@token` it came from, so it is not sent twice. */
	const addInline = (path: string) => {
		setInlined((previous) => {
			const { kept, full } = withInlinedFile(previous, path);
			if (full) setNotice(`最多内联 ${MAX_ATTACHMENTS} 个文件`);
			return kept;
		});
		setDraft(withoutMentionToken(state.draft));
		setDismissed(true);
	};

	const insertToken = (token: string) => {
		setDraft(withInsertedToken(state.draft, token));
		setDismissed(false);
		textareaRef.current?.focus();
	};

	const runCommand = (name: string): boolean =>
		runLocalCommand(name, {
			clearDraft: () => setDraft(""),
			newSession: () => void newSession(),
			compact: () => void compact(),
		});

	const submit = () => {
		const text = state.draft.trim();
		if (text.length === 0 && attachments.length === 0 && inlined.length === 0) {
			if (state.running) void abortRun();
			return;
		}
		if (text.startsWith("/")) {
			const name = text.slice(1).split(/\s+/)[0] ?? "";
			if (runCommand(name)) return;
		}
		const sentImages = attachments;
		const sentFiles = inlined;
		setNotice(null);
		void sendPrompt(text, {
			images: sentImages,
			files: sentFiles,
			...(state.running ? { behavior: queueMode } : {}),
		}).catch((error: unknown) => {
			// The bridge reads inlined files, so its refusals arrive here and not in the transcript.
			setNotice(error instanceof Error ? error.message : String(error));
			setDraft(text);
			setAttachments(sentImages);
			setInlined(sentFiles);
		});
		setAttachments([]);
		setInlined([]);
	};

	const completion: ComposerCompletion = {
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
			setDraft(withAcceptedMention(state.draft, candidate));
		},
		inlineMention: (index) => {
			const candidate = mentionCandidates[index];
			if (candidate !== undefined && !candidate.isDir) addInline(candidate.path);
		},
		dismiss: () => setDismissed(true),
	};

	return (
		// No lead tips in here: the toolbar sits under the field, so every bubble the
		// buttons raise would be drawn across the line the operator is typing. The buttons
		// keep the same words as aria-labels, and the row under the box spells the keys out.
		<div className={styles.composerWrap} data-lead-tip="off">
			<ComposerCompletionPopover completion={completion} />

			{notice !== null ? (
				<div className={styles.noticeBar}>
					<span>· {notice}</span>
					<button type="button" className={styles.noticeDismiss} onClick={() => setNotice(null)} aria-label="关闭提示">
						<SvgIcon name="close" size={12} />
					</button>
				</div>
			) : null}

			<ComposerQueue mode={queueMode} onModeChange={setQueueMode} />

			<ComposerDropZone onFiles={(dropped) => void addAttachments(dropped)}>
				<ComposerAttachments
					files={inlined}
					images={attachments}
					onRemoveFile={(path) => setInlined((previous) => withoutInlinedFile(previous, path))}
					onRemoveImage={(index) => setAttachments((previous) => withoutAttachmentAt(previous, index))}
				/>

				<ComposerInput
					value={state.draft}
					placeholder={inputHint}
					completion={completion}
					textareaRef={textareaRef}
					onChange={(draft) => {
						setDismissed(false);
						setDraft(draft);
					}}
					onSubmit={submit}
					onAttachFiles={(pasted) => void addAttachments(pasted)}
				/>

				<ComposerControls
					hasImages={attachments.length > 0}
					hasPayload={attachments.length > 0 || inlined.length > 0}
					onSend={submit}
					onAttachFiles={(picked) => void addAttachments(picked)}
					onInsertToken={insertToken}
				/>
			</ComposerDropZone>

			{/* Shortcuts stay outside the field so the placeholder can stay short. */}
			<div className={styles.hints}>
				<span>Enter 发送</span>
				<span>Shift+Enter 换行</span>
				<span>Shift+Tab 把文件内容附进消息</span>
			</div>
		</div>
	);
}
