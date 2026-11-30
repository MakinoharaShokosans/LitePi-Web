/**
 * What a keystroke in the field means while a completion list is open.
 *
 * The decision is kept apart from the handler that carries it out: an open list takes the
 * arrows, Tab and Enter before the draft does, and Enter sends only once nothing is left to
 * accept. `resolveComposerKey` says which of those a key is; ComposerInput does the rest.
 */

export type ComposerKeyAction =
	| { type: "step"; delta: 1 | -1 }
	| { type: "inline-mention" }
	| { type: "accept-mention" }
	| { type: "accept-command" }
	| { type: "dismiss" }
	| { type: "send" }
	| { type: "ignore" };

export interface ComposerKey {
	key: string;
	shiftKey: boolean;
	mentionCount: number;
	commandCount: number;
}

/**
 * The command list is only open when no mention token is, so the two never compete and one
 * step action serves whichever of them is showing.
 */
export function resolveComposerKey({ key, shiftKey, mentionCount, commandCount }: ComposerKey): ComposerKeyAction {
	if (mentionCount > 0) {
		if (key === "ArrowDown") return { type: "step", delta: 1 };
		if (key === "ArrowUp") return { type: "step", delta: -1 };
		if (key === "Tab" && shiftKey) return { type: "inline-mention" };
		if (key === "Tab" || (key === "Enter" && !shiftKey)) return { type: "accept-mention" };
		if (key === "Escape") return { type: "dismiss" };
	}

	if (commandCount > 0) {
		if (key === "ArrowDown") return { type: "step", delta: 1 };
		if (key === "ArrowUp") return { type: "step", delta: -1 };
		if (key === "Tab") return { type: "accept-command" };
		if (key === "Escape") return { type: "dismiss" };
	}

	if (key === "Enter" && !shiftKey) return commandCount > 0 ? { type: "accept-command" } : { type: "send" };
	return { type: "ignore" };
}
