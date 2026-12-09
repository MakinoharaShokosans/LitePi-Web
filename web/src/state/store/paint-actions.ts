/**
 * What the console paints: the bootstrap a tab makes, the startup check, the reconnect, and
 * every command that opens, starts, stops, switches, renames or deletes a session or a
 * workspace.
 *
 * One subject — which conversation is on screen, and whether its pi process is alive — and
 * one input besides the reducer: the state of the latest render.
 */

import type { ConsoleTransport } from "../../api/client.ts";
import type { BootstrapPayload, ProjectSessions, SessionState } from "../../api/types.ts";
import type { StateCell } from "./actions.ts";
import type { ConsoleActions } from "../console-store.tsx";
import { lastSessionOf } from "../model/queue.ts";
import { errorMessage } from "../transcript/turns.ts";
import type { Action, ConsoleState } from "../model/types.ts";

/** The rows of the command table this module builds. */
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

/**
 * How long a session switch has to take before the console admits it is waiting.
 *
 * Switching to a process that is already running answers in single-digit milliseconds, and a
 * strip that lives for 20 of them is a flicker. A cold start is the case worth a line.
 */
const STRIP_DELAY_MS = 200;

/** What a paint command needs to exist at all. */
export interface PaintActionWiring {
	/** The transport this console talks through: the bridge, or the demo fixture. */
	readonly client: ConsoleTransport;
	readonly dispatch: (action: Action) => void;
	/** The state of the latest render, read at call time instead of closed over. */
	readonly state: StateCell<ConsoleState>;
	/** Rebuilds the event stream: `reconnect` may be talking to a different transport now. */
	readonly rebuildStream: () => void;
}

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
export function createPaintActions({
	client,
	dispatch,
	state: stateRef,
	rebuildStream,
}: PaintActionWiring): PaintActions {
	// ---------------------------------------------------------------------------
	// What the bridge reports
	// ---------------------------------------------------------------------------

	const refreshStats = async (): Promise<void> => {
		if (client.mode !== "bridge") return;
		const live = await client.liveState();
		dispatch({ type: "set_stats", stats: live.stats });
	};

	const refreshSessions = async (): Promise<ProjectSessions[]> => {
		const projects = await client.sessions();
		dispatch({ type: "set_projects", projects });
		return projects;
	};

	/**
	 * The startup check: what the bridge found, and what it changed on disk while starting.
	 *
	 * Nothing awaits it, so a slow or silent bridge delays no paint; a report that never
	 * arrives leaves the strip absent rather than the console broken.
	 */
	const checkPreflight = async (refresh?: boolean): Promise<void> => {
		try {
			dispatch({ type: "set_preflight", report: await client.preflight(refresh) });
		} catch {
			// The report is machine state, not console state: a failed check is worth no bar.
		}
	};

	// ---------------------------------------------------------------------------
	// Getting a paint
	// ---------------------------------------------------------------------------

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
	 * The bootstrap call a tab makes for "whatever project it was on".
	 *
	 * The startup check may have pruned the directory this tab remembered — a project that
	 * was deleted while the tab sat open, an unmounted drive, a folder renamed in a shell.
	 * Asking for it again can only answer `404 no such directory`, so the second attempt
	 * forgets the workspace and takes the bridge's own choice: a row that is gone should not
	 * leave a tab stuck on an error, and the sidebar it repaints no longer offers the row.
	 */
	const bootstrapOrAnyProject = async (): Promise<BootstrapPayload> => {
		try {
			return await client.bootstrap();
		} catch (error) {
			if (!(error instanceof Error) || !/no such directory/.test(error.message)) throw error;
			client.setWorkspace(null);
			return client.bootstrap();
		}
	};

	/**
	 * Repaints from whatever transport answers now.
	 *
	 * Used after a login, after a project is deleted, and by the demo banner's retry: in
	 * every case the transport may have changed since the last paint.
	 */
	const reloadFromBridge = async (): Promise<void> => {
		try {
			const auth = await client.auth();
			dispatch({ type: "set_auth", auth });
			if (auth.required && !auth.authenticated) return;
		} catch {
			// A bridge that cannot answer `/api/auth/status` is not a bridge this tab can use.
		}
		const payload = await bootstrapOrAnyProject();
		client.setWorkspace(payload.project.cwd);
		dispatch({ type: "hydrate", payload: await startPainted(payload) });
		// A repaint is the one moment a mounted drive or a pruned project can have changed.
		void checkPreflight();
	};

	/**
	 * #25: one action behind both banners. Forgetting the transport choice is what lets a tab
	 * that fell back to the demo find the bridge again; the new epoch rebuilds the stream.
	 */
	const retryBootstrap = async (): Promise<void> => {
		client.reset();
		await reloadFromBridge();
		rebuildStream();
	};

	// ---------------------------------------------------------------------------
	// Choosing a paint
	// ---------------------------------------------------------------------------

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

	const commands: ConsolePaintCommands = {
		// --- the bridge repaint (#25) ---
		reconnect: retryBootstrap,
		retryBootstrap,
		checkPreflight,
		refreshStats,
		refreshSessions,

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

		// --- workspace lifecycle (#4, #7, #23) ---
		activateWorkspace: async (cwd) => {
			if (stateRef.current.project?.cwd === cwd) return;
			await discardEmptySession();
			client.setWorkspace(cwd);
			// Back to the session this workspace was last painted at, when it still exists:
			// a background turn should not be found by opening whatever is newest.
			client.setSession(lastSessionOf(cwd, stateRef.current.projects, stateRef.current.workspaces));
			const payload = await client.bootstrap();
			dispatch({ type: "hydrate", payload: await startPainted(payload) });
		},
		openWorkspace: async (path) => {
			await discardEmptySession();
			const payload = await client.openWorkspace(path);
			client.setWorkspace(payload.project.cwd);
			dispatch({ type: "hydrate", payload });
		},
		closeWorkspace: async (cwd) => {
			const workspaces = await client.closeWorkspace(cwd);
			dispatch({ type: "set_workspaces", workspaces });
		},
		forgetWorkspace: async (cwd) => {
			const workspaces = await client.forgetWorkspace(cwd);
			dispatch({ type: "set_workspaces", workspaces });
		},
		registerWorkspace: async (path) => {
			const workspaces = await client.registerWorkspace(path);
			dispatch({ type: "set_workspaces", workspaces });
		},
		deleteProject: async (cwd) => {
			const result = await client.deleteWorkspace(cwd);
			dispatch({ type: "set_workspaces", workspaces: result.workspaces });
			dispatch({ type: "set_projects", projects: result.projects });
			if (stateRef.current.project?.cwd === cwd) await reloadFromBridge();
		},
		stopAll: async () => {
			const workspaces = await client.stopAll();
			dispatch({ type: "set_workspaces", workspaces });
			dispatch({ type: "set_process", process: "stopped" });
			dispatch({ type: "set_stop_feedback", text: "全部 pi 进程已停止 · 会话与文件保留" });
		},
	};

	return { commands, bootstrapOrAnyProject, startPainted, reloadFromBridge };
}
