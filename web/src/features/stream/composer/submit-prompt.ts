/**
 * What Enter does: abort a run when there is nothing to say, answer a local slash command, or
 * send — and put the text and the attachments back if the bridge turns the send down.
 *
 * A function rather than a hook: it keeps nothing between keystrokes. Out of the component it
 * reads as the three decisions it is, and the one branch that matters — a refusal from the
 * bridge lands in the notice bar rather than in the transcript, because the bridge reads the
 * inlined files and the transcript never saw them.
 */

import type { PromptOptions } from "../../../api/client.ts";
import type { ImageAttachment } from "../../../api/types.ts";
import type { AttachmentDraft } from "./use-attachments.ts";

export interface SubmitPromptOptions {
	draft: string;
	/** Whether a turn is already running, which decides whether the send carries a behavior. */
	running: boolean;
	/** How the next send behaves while a turn runs: queued locally (the default), or steered in. */
	queueMode: "steer" | "followUp";
	attachments: AttachmentDraft;
	sendPrompt: (text: string, options?: PromptOptions) => Promise<void>;
	setDraft: (draft: string) => void;
	abortRun: () => Promise<void>;
	/** Runs a local slash command; `false` means no local command matched, so pi gets the text. */
	runCommand: (name: string) => boolean;
}

export function submitPrompt({
	draft,
	running,
	queueMode,
	attachments,
	sendPrompt,
	setDraft,
	abortRun,
	runCommand,
}: SubmitPromptOptions): void {
	const text = draft.trim();
	if (text.length === 0 && !attachments.hasPayload) {
		if (running) void abortRun();
		return;
	}
	if (text.startsWith("/")) {
		const name = text.slice(1).split(/\s+/)[0] ?? "";
		if (runCommand(name)) return;
	}
	const sentImages: ImageAttachment[] = attachments.images;
	const sentFiles: string[] = attachments.files;
	attachments.say(null);
	void sendPrompt(text, {
		images: sentImages,
		files: sentFiles,
		...(running ? { behavior: queueMode } : {}),
	}).catch((error: unknown) => {
		attachments.say(error instanceof Error ? error.message : String(error));
		setDraft(text);
		attachments.restore(sentImages, sentFiles);
	});
	attachments.clear();
}
