/**
 * The field itself: the textarea, the completion popover it opens above the composer, and
 * the send button that closes the prompt.
 *
 * The popover and the button stand outside the `<textarea>` in the markup — the popover above
 * the queue strip, the button in the toolbar under the box — so they are exported beside the
 * field rather than nested in it. All three read the same `completion`, which is why an
 * arrow key moved here is the row the popover highlights.
 */

import { type ClipboardEvent, type KeyboardEvent, type RefObject, useEffect } from "react";
import { SendStopMorphIcon, useLeadTip } from "../../../primitives/index.ts";
import { useConsole } from "../../../state/console-store.tsx";
import completionStyles from "./ComposerCompletion.module.css";
import styles from "./EngineeringComposer.module.css";
import { pastedImages } from "./attachments.ts";
import type { ComposerCompletion } from "./completion.ts";
import { resolveComposerKey } from "./keyboard.ts";

export interface ComposerInputProps {
	value: string;
	placeholder: string;

	completion: ComposerCompletion;
	/** The context menu inserts `@` or `/` and moves focus back here. */
	textareaRef: RefObject<HTMLTextAreaElement | null>;
	onChange: (draft: string) => void;
	onSubmit: () => void;
	onAttachFiles: (files: File[]) => void;
}

export function ComposerInput({
	value,
	placeholder,

	completion,
	textareaRef,
	onChange,
	onSubmit,
	onAttachFiles,
}: ComposerInputProps) {
	/*
	 * The field grows with the draft, up to the height the stylesheet allows.
	 *
	 * The height is measured rather than counted: a line of CJK and a line of code are not the
	 * same number of pixels, so `rows` guessed wrong the moment a draft wrapped. The cap stays
	 * in CSS — `max-height` clamps whatever is set here, and past it the field scrolls.
	 */
	useEffect(() => {
		const field = textareaRef.current;
		if (field === null) return;
		field.style.height = "auto";
		field.style.height = `${field.scrollHeight}px`;
	}, [value, textareaRef]);

	const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
		const action = resolveComposerKey({
			key: event.key,
			shiftKey: event.shiftKey,
			mentionCount: completion.mentions.length,
			commandCount: completion.commands.length,
		});
		switch (action.type) {
			case "step":
				event.preventDefault();
				completion.step(action.delta);
				return;
			case "inline-mention":
				event.preventDefault();
				completion.inlineMention(completion.mentionIndex);
				return;
			case "accept-mention":
				event.preventDefault();
				completion.acceptMention(completion.mentionIndex);
				return;
			case "accept-command":
				event.preventDefault();
				completion.acceptCommand(completion.commandIndex);
				return;
			case "dismiss":
				event.preventDefault();
				completion.dismiss();
				return;
			case "send":
				event.preventDefault();
				onSubmit();
				return;
			case "ignore":
				return;
		}
	};

	// A pasted image is an attachment, not two hundred characters of base64 in the draft.
	const onPaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
		const pasted = pastedImages(event.clipboardData);
		if (pasted.length === 0) return;
		event.preventDefault();
		onAttachFiles(pasted);
	};

	return (
		<textarea
			ref={textareaRef}
			id="litepi-composer"
			className={styles.textarea}
			rows={2}
			placeholder={placeholder}
			value={value}
			onChange={(event) => onChange(event.target.value)}
			onKeyDown={onKeyDown}
			onPaste={onPaste}
		/>
	);
}

export interface ComposerCompletionPopoverProps {
	completion: ComposerCompletion;
}

/**
 * The open `/` or `@` list. It is drawn above the queue strip so it never covers the field,
 * and it takes the mouse the same way the keys do: mousedown keeps the field focused, the
 * click selects — the event a screen reader dispatches when it activates an option.
 */
export function ComposerCompletionPopover({ completion }: ComposerCompletionPopoverProps) {
	const inlineTip = useLeadTip("读取文件内容并附在这条消息里");

	if (completion.mentions.length > 0) {
		return (
			<div className={completionStyles.completionPopover} role="listbox" aria-label="文件补全">
				{completion.mentions.map((candidate, index) => (
					<div key={candidate.path} className={completionStyles.completionRow} role="presentation">
						<button
							type="button"
							role="option"
							aria-selected={index === completion.mentionIndex}
							data-active={index === completion.mentionIndex ? "true" : "false"}
							className={completionStyles.completionItem}
							onMouseDown={(event) => event.preventDefault()}
							onClick={() => completion.acceptMention(index)}
						>
							<span className={completionStyles.completionTitle}>{candidate.label}</span>
							<span className={completionStyles.completionDesc}>{candidate.isDir ? "目录" : "文件"}</span>
						</button>
						{candidate.isDir ? null : (
							<button
								type="button"
								className={completionStyles.inlineButton}
								{...inlineTip}
								onMouseDown={(event) => event.preventDefault()}
								onClick={() => completion.inlineMention(index)}
							>
								内联
							</button>
						)}
					</div>
				))}
				<div className={completionStyles.completionHint}>Tab 插入路径 · Shift+Tab 内联内容 · Esc 关闭</div>
			</div>
		);
	}

	if (completion.commands.length === 0) return null;

	return (
		<div className={completionStyles.completionPopover} role="listbox" aria-label="命令补全">
			{completion.commands.map((candidate, index) => (
				<button
					key={candidate.key}
					type="button"
					role="option"
					aria-selected={index === completion.commandIndex}
					data-active={index === completion.commandIndex ? "true" : "false"}
					className={completionStyles.completionItem}
					onMouseDown={(event) => event.preventDefault()}
					onClick={() => completion.acceptCommand(index)}
				>
					<span className={completionStyles.completionTitle}>{candidate.label}</span>
					<span className={completionStyles.completionDesc}>{candidate.description}</span>
				</button>
			))}
		</div>
	);
}

export interface ComposerSendButtonProps {
	/** Images or inlined files: a prompt with either is worth sending without text. */
	hasPayload: boolean;
	onSend: () => void;
}

/** Sends the draft, or aborts the running turn when there is nothing to send. */
export function ComposerSendButton({ hasPayload, onSend }: ComposerSendButtonProps) {
	const { state } = useConsole();
	const sendTip = useLeadTip(state.running ? "中止当前回合" : "发送指令", state.running ? "Esc" : "Enter");
	// The demo transport has no pi behind it: typing would suggest a message goes out.
	const demo = state.connection === "demo";
	// An empty draft during a run means the click aborts; any text means it still sends.
	const aborting = state.running && state.draft.trim().length === 0;

	return (
		<button
			type="button"
			className={`eng-icon-btn ${styles.sendButton}`}
			data-pending={state.pending ? "true" : "false"}
			data-abort={aborting ? "true" : "false"}
			data-active={
				!aborting && (state.pending || state.running || state.draft.trim().length > 0 || hasPayload)
					? "true"
					: "false"
			}
			// A send that pi has not acknowledged yet must not be sent twice.
			disabled={state.pending || demo}
			onClick={onSend}
			{...sendTip}
		>
			<SendStopMorphIcon running={aborting} size={14} />
			{state.pending ? <span className={styles.sendLabel}>发送中…</span> : null}
		</button>
	);
}
