/**
 * The session half of the paint commands: which conversation is on screen, and what a click
 * that changes it does to the one being left.
 *
 * Split out of `paint-actions.ts`, which had grown to hold the connection, the session and the
 * workspace in one 485-line closure — three subjects that share a wiring but no rules. The
 * piece they do share, "an empty session is disposed of when the click leaves it", is here
 * because both the session commands and the workspace commands ask for it.
 */

import type { ConsoleTransport } from "../../../api/client.ts";
import type { BootstrapPayload, SessionState } from "../../../api/types.ts";
import type { ConsoleActions } from "../../console-store.tsx";
import type { Action, ConsoleState } from "../../model/types.ts";
import { errorMessage } from "../../transcript/turns.ts";
import type { StateCell } from "../actions.ts";

/** What a paint command needs to exist at all. */
export interface PaintWiring {
	/** The transport this console talks through: the bridge, or the demo fixture. */
	readonly client: ConsoleTransport;
	readonly dispatch: (action: Action) => void;
	/** The state of the latest render, read at call time instead of closed over. */
	readonly state: StateCell<ConsoleState>;
}

/**
 * How long a session switch has to take before the console admits it is waiting.
 *
 * Switching to a process that is already running answers in single-digit milliseconds, and a
 * strip that lives for 20 of them is a flicker. A cold start is the case worth a line.
 */
const STRIP_DELAY_MS = 200;

/**
 * The session on screen while it still holds nothing said in it, or null.
 *
 * `session.messageCount` is the count bootstrap handed over: a turn does not rewrite it, so the
 * number alone calls a conversation that has been spoken into empty. The turns on screen are the
 * local truth, and the disagreement was a `+` button that stopped doing anything the moment the
 * first message went out — the guard read "still empty", the process was running, and it returned.
 */
function unsulliedSession(state: ConsoleState): SessionState | null {
	const session = state.session;
	if (session === null || session.messageCount > 0 || state.turns.length > 0) return null;
	return session;
}


export interface SessionPaint {
	readonly commands: Pick<
		ConsoleActions,
		| "newSession"
		| "switchSession"
		| "openSession"
		| "stopSession"
		| "renameSession"
		| "deleteSession"
		| "forkAt"
		| "loadOlder"
	>;
	/** Starts the session a paint landed on, when it is not already running. */
	readonly startPainted: (payload: BootstrapPayload) => Promise<BootstrapPayload>;
	/** Deletes the conversation on screen when nobody has said anything in it. */
	readonly discardEmptySession: () => Promise<void>;
}

/** Builds the session commands; the connection and workspace sets are built around these. */
export function createSessionPaint({ client, dispatch, state: stateRef }: PaintWiring): SessionPaint {
	/**
	 * Starts the session a paint landed on, when it is not already running.
	 *
	 * The console shows exactly one conversation, and its model, reasoning and command menus
	 * are calls into that conversation's process: a page that opens onto a stopped session
	 * leaves every control read-only. #1 still holds for the bridge itself — a bridge with no
	 * browser attached starts nothing, and starting a session is a click, not a boot.
	 */
	const startPainted = async (payload: BootstrapPayload): Promise<BootstrapPayload> => {
		const file = payload.state?.sessionFile;
		// The demo transport has no processes to start; only a real bridge can be asked.
		if (payload.process !== "stopped" || file === undefined || client.mode !== "bridge") return payload;
		const cwd = payload.project.cwd;
		client.setWorkspace(cwd);
		client.setSession(file);
		// A failed start leaves the read-only paint in place; startAndPaint reports the reason
		// when the operator asked for this session by name.
		return client.openSession(cwd, file).catch(() => payload);
	};

	/**
	 * Deletes the conversation on screen when nobody has said anything in it.
	 *
	 * A new session starts its process before the first message, so leaving one behind would
	 * fill the rail and the session tree with conversations that never held more than a
	 * model choice. A running turn, a pending send or a compaction is never "empty": those
	 * are what the messages on disk do not show yet. Called before the console paints
	 * something else, so the click that leaves the session also disposes of it.
	 */
	const discardEmptySession = async (): Promise<void> => {
		const current = stateRef.current;
		const session = current.session;
		const cwd = current.project?.cwd;
		const path = session?.sessionFile;
		if (session === null || path === undefined || cwd === undefined) return;
		if (unsulliedSession(current) === null) return;
		if (current.running || current.pending || session.isStreaming || session.isCompacting) return;
		// The demo transport has one conversation and no session tree to keep tidy.
		if (client.mode === "demo") return;
		try {
			await client.deleteSession(path);
		} catch {
			// A session the bridge refused to delete stays where it is: an abandoned empty
			// conversation is not worth a bar over the transcript the operator just opened.
		}
	};

	/**
	 * Starts one session's process and paints it.
	 *
	 * Choosing a session is asking to use it, so the process starts with the click rather than
	 * with the first message: the model and reasoning menus are calls into that process and
	 * would otherwise be read-only until something was sent. A start that fails still paints
	 * the file on disk, so the console never goes blank on a broken session.
	 */
	/**
	 * The session the newest click asked for.
	 *
	 * Starting pi is slow (MCP servers, the model list), and nothing stops a second click while
	 * the first is in flight: a cold session answered after a warm one would paint the wrong
	 * conversation, and the loser's `end_open` cleared the winner's strip.
	 */
	let newestPaint: string | null = null;

	const startAndPaint = async (cwd: string, path: string): Promise<void> => {
		newestPaint = path;
		// Reading another conversation is leaving this one; an unsent one does not survive it.
		// The snapshot is taken first: the paints below replace what `stateRef` holds.
		const leaving = path !== stateRef.current.session?.sessionFile ? discardEmptySession() : Promise.resolve();
		client.setWorkspace(cwd);
		client.setSession(path);
		// Paint what exists *now* — the file on disk, or a process that is already running —
		// before asking for a process to be started. Starting pi is the slow half of this
		// click (MCP servers, the model list); reading the file is not, and a console that
		// keeps the previous conversation on screen for a second reads as a hung click.
		// A session whose process is already up answers in milliseconds, and a strip that
		// appears for 30 ms is a flicker rather than information. It waits to see whether this
		// click is slow, then stays up until the process has answered.
		const strip = setTimeout(() => dispatch({ type: "begin_open", path }), STRIP_DELAY_MS);
		try {
			const painted = await client.bootstrap();
			if (newestPaint === path) dispatch({ type: "set_session", payload: painted });
		} catch {
			// The read-only paint is the fast half, not the authoritative one: the start below
			// reports a bridge that is not answering.
		}
		await leaving;
		try {
			const opened = await client.openSession(cwd, path);
			if (newestPaint !== path) return;
			dispatch({ type: "set_session", payload: opened });
		} catch (error) {
			if (newestPaint !== path) return;
			// After the paint below, not before: a paint clears the bar, so a message set first
			// would be wiped by the line that follows it.
			const failed = await client.bootstrap().catch(() => null);
			if (failed !== null) dispatch({ type: "set_session", payload: failed });
			dispatch({
				type: "set_stop_feedback",
				text: `启动失败 · ${errorMessage(error, "请求未送达 bridge")} · 先按文件显示`,
			});
		} finally {
			clearTimeout(strip);
			if (newestPaint === path) {
				dispatch({ type: "end_open" });
				// Opening a session clears its background-work badge.
				dispatch({ type: "mark_session_seen", path });
			}
		}
	};

	/**
	 * Starts a new conversation in `cwd` (default: the painted project) and paints it.
	 *
	 * The process starts with the click, not with the first message: the model and reasoning
	 * menus are calls into that process, and a console that unlocks them only after a turn
	 * makes the operator spend a turn to pick a model. An empty session already on screen is
	 * the one the click means, so asking twice does not spawn a second process and file.
	 */
	const newSessionIn = async (cwd?: string): Promise<void> => {
		const current = stateRef.current;
		const target = cwd ?? current.project?.cwd;
		if (target === undefined) {
			dispatch({ type: "set_stop_feedback", text: "新建会话失败 · 先打开一个项目" });
			return;
		}

		const empty = current.project?.cwd === target ? unsulliedSession(current) : null;
		if (empty !== null) {
			const file = empty.sessionFile;
			// Nothing was said in it yet: reuse the session on screen, starting it if a stop took
			// its process away, rather than leaving a second empty conversation behind.
			if (current.process === "running") return;
			if (file !== undefined) {
				await startAndPaint(target, file);
				return;
			}
		}

		client.setWorkspace(target);
		// Leaving an empty conversation for a new one: the click disposes of the old one too.
		await discardEmptySession();
		try {
			const payload = await client.newSession();
			client.setSession(payload.state?.sessionFile ?? null);
			dispatch({ type: "set_session", payload });
		} catch (error) {
			dispatch({
				type: "set_stop_feedback",
				text: `新建会话失败 · ${errorMessage(error, "请求未送达 bridge")}`,
			});
		}
	};

	// ---------------------------------------------------------------------------
	// The rows
	// ---------------------------------------------------------------------------


	const commands: SessionPaint["commands"] = {
		// --- session lifecycle (#1, #6, #8, #14, #22) ---
		newSession: (cwd) => newSessionIn(cwd),
		/** Selecting a session starts it: another session keeps running in the background. */
		switchSession: (cwd, path) => startAndPaint(cwd, path),
		/** Starts a session's pi process explicitly. */
		openSession: (cwd, path) => startAndPaint(cwd, path),
		stopSession: async (path) => {
			const workspaces = await client.stopSession(path);
			dispatch({ type: "set_workspaces", workspaces });
			// The process we were reading is gone, so its turn will never report back:
			// close what is on screen instead of leaving it "running" forever.
			if (path === stateRef.current.session?.sessionFile) {
				dispatch({ type: "apply_events", events: [{ type: "agent_settled", aborted: true }] });
				// The process is gone, so the console must stop offering to call into it: model and
				// reasoning switches, `/` commands and the start button all key off this.
				dispatch({ type: "set_process", process: "stopped" });
			}
		},
		renameSession: async (cwd, path, name) => {
			client.setWorkspace(cwd);
			const projects = await client.renameSession(path, name);
			dispatch({ type: "set_projects", projects });
			dispatch({ type: "rename_session", path, name });
		},
		deleteSession: async (cwd, path) => {
			client.setWorkspace(cwd);
			const projects = await client.deleteSession(path);
			dispatch({ type: "set_projects", projects });
			if (stateRef.current.session?.sessionFile === path) {
				client.setSession(null);
				const payload = await client.bootstrap();
				// The console lands on whatever session is left: it runs, like any other click.
				dispatch({ type: "set_session", payload: await startPainted(payload) });
			}
		},
		forkAt: async (turn) => {
			// Every turn after this one is dropped, counted from the end of the file rather
			// than from the screen: a paged transcript only paints the newest turns.
			const dropTurns = stateRef.current.turns.filter(
				(candidate) => candidate.index > turn.index && candidate.userPrompt.trim().length > 0,
			).length;
			let payload: BootstrapPayload;
			try {
				payload = await client.forkSession(dropTurns);
			} catch (error) {
				// A fork that did not happen must say so: the transcript still belongs to
				// the session the operator was reading.
				dispatch({ type: "set_stop_feedback", text: `分叉失败 · ${errorMessage(error, "请求未送达 bridge")}` });
				return;
			}
			client.setSession(payload.state?.sessionFile ?? null);
			dispatch({ type: "set_session", payload });
			// The question is the reason to fork: it goes back as a draft, not as a send.
			dispatch({ type: "set_draft", draft: turn.userPrompt });
			dispatch({ type: "set_stop_feedback", text: "已分叉到新会话 · 原会话保留并标记为 (已分叉)" });
			await Promise.all([
				client.sessions().then((projects) => dispatch({ type: "set_projects", projects })),
				client.workspaces().then((workspaces) => dispatch({ type: "set_workspaces", workspaces })),
			]);
		},
		loadOlder: async () => {
			const state = stateRef.current;
			const oldest = state.oldestOffset;
			if (!state.hasMore || state.loadingOlder || oldest <= 0) return;
			/** The conversation this page belongs to; a switch while it is in flight drops it. */
			const painted = state.session?.sessionFile;
			dispatch({ type: "set_loading_older", loading: true });
			try {
				const page = await client.messagePage(oldest);
				if (stateRef.current.session?.sessionFile !== painted) return;
				dispatch({
					type: "prepend_older",
					messages: page.messages,
					compactions: page.compactions,
					hasMore: page.hasMore,
					oldestOffset: page.oldestOffset,
					turnOffset: page.turnOffset,
				});
			} catch (error) {
				if (stateRef.current.session?.sessionFile !== painted) return;
				dispatch({
					type: "set_stop_feedback",
					text: `载入更早的回合失败 · ${errorMessage(error, "请求未送达 bridge")}`,
				});
			} finally {
				// The button waits on this flag: a failed load must not leave it saying 载入中…
				if (stateRef.current.session?.sessionFile === painted) {
					dispatch({ type: "set_loading_older", loading: false });
				}
			}
		},

	};

	return { commands, startPainted, discardEmptySession };
}
