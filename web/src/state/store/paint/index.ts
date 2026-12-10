/**
 * The paint commands: everything that replaces what the console is looking at.
 *
 * Three subjects, three files, one wiring — the connection (`connection.ts`), the session
 * (`session.ts`) and the workspace (`workspace.ts`). They were one 485-line closure, which is
 * why a change to "which project is open" and a change to "which tab is reconnecting" landed in
 * the same diff and read as one story.
 */

import type { BootstrapPayload } from "../../../api/types.ts";
import type { ConsoleActions } from "../../console-store.tsx";
import { createConnectionPaint, type ConnectionWiring } from "./connection.ts";
import { createSessionPaint } from "./session.ts";
import { createWorkspacePaint } from "./workspace.ts";

export { type ConnectionWiring as PaintActionWiring } from "./connection.ts";

export type ConsolePaintCommands = Pick<
	ConsoleActions,
	| "reconnect"
	| "retryBootstrap"
	| "checkPreflight"
	| "refreshStats"
	| "refreshSessions"
	| "newSession"
	| "activateWorkspace"
	| "openWorkspace"
	| "closeWorkspace"
	| "forgetWorkspace"
	| "stopSession"
	| "switchSession"
	| "renameSession"
	| "deleteSession"
	| "registerWorkspace"
	| "deleteProject"
	| "stopAll"
	| "openSession"
	| "loadOlder"
	| "forkAt"
>;

/** The paint commands, plus the helpers the store and the effects ask for. */
export interface PaintActions {
	readonly commands: ConsolePaintCommands;
	/** The bootstrap call a tab makes for "whatever project it was on". */
	readonly bootstrapOrAnyProject: () => Promise<BootstrapPayload>;
	/** Starts the session a paint landed on, when it is not already running. */
	readonly startPainted: (payload: BootstrapPayload) => Promise<BootstrapPayload>;
	/** Repaints from whatever transport answers now: a login, a deleted project, a retry. */
	readonly reloadFromBridge: () => Promise<void>;
}

/** Builds the paint commands once: the provider keeps the result for the life of the page. */
export function createPaintActions(wiring: ConnectionWiring): PaintActions {
	const session = createSessionPaint(wiring);
	const connection = createConnectionPaint(wiring, session);
	const workspace = createWorkspacePaint(wiring, session, connection);

	return {
		commands: {
			...connection.commands,
			...session.commands,
			...workspace.commands,
		},
		bootstrapOrAnyProject: connection.bootstrapOrAnyProject,
		startPainted: session.startPainted,
		reloadFromBridge: connection.reloadFromBridge,
	};
}
