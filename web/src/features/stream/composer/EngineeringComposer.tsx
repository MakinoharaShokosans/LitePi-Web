/**
 * The prompt field and everything the prompt carries.
 *
 * What the field remembers lives in the modules beside this one: `use-completion.ts` holds the
 * two lists that open over it, `use-attachments.ts` what the send carries, `commands.ts` the
 * slash commands the console answers itself, and `submit-prompt.ts` the decision Enter makes.
 * What is left here is the draft the console owns, how the next send behaves, and the order
 * those pieces are drawn in — one piece of local state, not seven.
 */

import { useEffect, useRef, useState } from "react";
import { SvgIcon } from "../../../primitives/index.ts";
import { useConsole } from "../../../state/console-store.tsx";
import stage from "./ComposerStage.module.css";
import styles from "./EngineeringComposer.module.css";
import { runLocalCommand } from "./commands.ts";
import { ComposerAttachments, ComposerDropZone } from "./ComposerAttachments.tsx";
import { ComposerControls } from "./ComposerControls.tsx";
import { ComposerCompletionPopover, ComposerInput } from "./ComposerInput.tsx";
import { ComposerQueue } from "./ComposerQueue.tsx";
import { ComposerStatusBar } from "./ComposerStatusBar.tsx";
import { submitPrompt } from "./submit-prompt.ts";
import { useAttachments } from "./use-attachments.ts";
import { useCompletion } from "./use-completion.ts";

export function EngineeringComposer() {
	const { state, sendPrompt, abortRun, setDraft, newSession, compact, listFiles } = useConsole();
	/** How the next send behaves while a turn runs: queued locally (the default), or steered in. */
	const [queueMode, setQueueMode] = useState<"steer" | "followUp">("followUp");
	const attachments = useAttachments();
	const textareaRef = useRef<HTMLTextAreaElement | null>(null);
	/** True for a moment after a key lands, so the bead and the bars can answer the typing. */
	const [typing, setTyping] = useState(false);

	useEffect(() => {
		if (state.draft.trim().length === 0) {
			setTyping(false);
			return;
		}
		setTyping(true);
		const timer = window.setTimeout(() => setTyping(false), 650);
		return () => window.clearTimeout(timer);
	}, [state.draft]);

	// The demo transport has no pi behind it: a send replays one scripted turn, so the field
	// stays usable and the hint says what the answer will be.
	const demo = state.connection === "demo";
	const inputHint = demo ? "演示模式：回车重放一段内置脚本回答" : "输入任务，/ 触发命令 · @ 引用文件";

	const runCommand = (name: string): boolean =>
		runLocalCommand(name, {
			clearDraft: () => setDraft(""),
			newSession: () => void newSession(),
			compact: () => void compact(),
		});

	const completion = useCompletion({
		draft: state.draft,
		commands: state.commands,
		cwd: state.project?.cwd ?? null,
		listFiles,
		setDraft,
		onInline: attachments.addFile,
		runCommand,
	});

	const submit = () =>
		submitPrompt({
			draft: state.draft,
			running: state.running,
			queueMode,
			attachments,
			sendPrompt,
			setDraft,
			abortRun,
			runCommand,
		});

	const insertToken = (token: string) => {
		completion.insert(token);
		textareaRef.current?.focus();
	};

	return (
		// No lead tips in here: the toolbar sits under the field, so every bubble the
		// buttons raise would be drawn across the line the operator is typing. The buttons
		// keep the same words as aria-labels, and the row under the box spells the keys out.
		<div className={stage.composerWrap} data-lead-tip="off">
			<ComposerCompletionPopover completion={completion} />

			{/* The gallery kicker: the console's name, and what the field is doing with it. */}
			<div className={stage.editorialHeader} aria-hidden="true">
				<span className={stage.brand}>LITEPI · ATELIER</span>
				<span>{typing ? `RESONANCE · ${String(state.draft.trim().length).padStart(2, "0")}` : "AMBIENT · CALM"}</span>
			</div>

			{attachments.notice !== null ? (
				<div className={styles.noticeBar}>
					<span>· {attachments.notice}</span>
					<button
						type="button"
						className={styles.noticeDismiss}
						onClick={() => attachments.say(null)}
						aria-label="关闭提示"
					>
						<SvgIcon name="close" size={12} />
					</button>
				</div>
			) : null}

			<ComposerQueue />

			<ComposerDropZone onFiles={(dropped) => void attachments.addImages(dropped)}>
				{/* The band inside the card: what the console is doing, and what Enter will do about it. */}
				<ComposerStatusBar
					running={state.running}
					pending={state.pending}
					process={state.process}
					typing={typing}
					mode={queueMode}
					onModeChange={setQueueMode}
				/>

				<div className={stage.divider} aria-hidden="true" />

				<ComposerAttachments
					files={attachments.files}
					images={attachments.images}
					onRemoveFile={attachments.removeFile}
					onRemoveImage={attachments.removeImage}
				/>

				<ComposerInput
					value={state.draft}
					placeholder={inputHint}
					completion={completion}
					textareaRef={textareaRef}
					onChange={(draft) => {
						completion.reopen();
						setDraft(draft);
					}}
					onSubmit={submit}
					onAttachFiles={(pasted) => void attachments.addImages(pasted)}
				/>

				<ComposerControls
					hasPayload={attachments.hasPayload}
					onSend={submit}
				/>
			</ComposerDropZone>

			{/* Shortcuts stay outside the field so the placeholder can stay short. */}
			<div className={stage.hints}>
				<span>
					<kbd className={stage.kbd}>Enter</kbd> 发送
				</span>
				<span>
					<kbd className={stage.kbd}>Shift+Enter</kbd> 换行
				</span>
				<span>
					<kbd className={stage.kbd}>Shift+Tab</kbd> 把文件内容附进消息
				</span>
			</div>
		</div>
	);
}
