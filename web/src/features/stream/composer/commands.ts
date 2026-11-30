/**
 * The slash commands the console answers by itself.
 *
 * Everything else in the `/` menu belongs to pi and is sent as a prompt, so this file is the
 * whole local side of that list: the names the completion offers, and what each one does to
 * the console when the operator picks it.
 */

import type { CommandInfo } from "../../../api/types.ts";

export const LOCAL_COMMANDS: CommandInfo[] = [
	{ name: "new", description: "新建会话", source: "prompt" },
	{ name: "compact", description: "压缩当前会话上下文", source: "prompt" },
	{ name: "clear", description: "清空输入框", source: "prompt" },
];

/** What a local command may reach on the console; the composer passes its own actions in. */
export interface LocalCommandActions {
	clearDraft: () => void;
	newSession: () => void;
	compact: () => void;
}

/** Runs a local command by name. `false` means no local command matched, so pi gets the text. */
export function runLocalCommand(name: string, actions: LocalCommandActions): boolean {
	switch (name) {
		case "new":
			actions.clearDraft();
			actions.newSession();
			return true;
		case "compact":
			actions.clearDraft();
			actions.compact();
			return true;
		case "clear":
			actions.clearDraft();
			return true;
		default:
			return false;
	}
}
