/**
 * The console reducer: a bootstrap payload becomes a painted session, and every other action
 * is one field of ConsoleState moving at the console's request.
 *
 * Renderer-free on purpose (see scripts/check-boundaries.mjs): a test loads this module for
 * the reducer alone.
 */

import { apiClient } from "../../api/client.ts";
import type { BootstrapPayload } from "../../api/types.ts";
import { applyEvent, applyEvents } from "./events.ts";
import { readLocalQueue } from "../model/queue.ts";
import { failSend, mergeLiveFlags, newTurn, nextTurnIndex } from "./turns.ts";
import type { Action, ConsoleState } from "../model/types.ts";
import { turnsFromMessages } from "./wire.ts";

function hydrate(state: ConsoleState, payload: BootstrapPayload): ConsoleState {
	const sameWorkspace = state.project?.cwd === payload.project.cwd;
	const sessionFile = payload.state?.sessionFile ?? null;
	// A repaint of the session already on screen keeps what the operator queued meanwhile.
	const sameSession = sessionFile !== null && state.session?.sessionFile === sessionFile;
	// The file on disk carries no half-written answer, so replaying it closes every turn. A
	// session the bridge reports as streaming is mid-turn: leaving that turn closed drew
	// "正在准备这一轮…" over an answer still arriving, and `withActiveTurn` had no id to append
	// the rest to. Re-attaching the last turn is what makes a revisit resume instead of restart.
	const streaming = payload.state?.isStreaming === true;
	const turns = turnsFromMessages(
		payload.messages,
		payload.compactions,
		payload.turnOffset ?? 0,
		payload.oldestOffset ?? 0,
	);
	const live = streaming ? turns.at(-1) : undefined;
	if (live !== undefined) live.status = "streaming";
	return {
		...state,
		project: payload.project,
		workspaces: payload.workspaces,
		projects: payload.projects,
		session: payload.state,
		models: payload.models,
		thinkingLevels: payload.thinkingLevels,
		commands: payload.commands,
		// A workspace with no session has no run behind it: the empty state is null, not an invention.
		stats: payload.state === null ? null : payload.stats,
		turns,
		activeTurnId: live?.id ?? null,
		pendingEchoTurnId: null,
		running: streaming,
		pending: false,
		process: payload.process ?? "stopped",
		pagedBack: false,
		hasMore: payload.hasMore ?? false,
		oldestOffset: payload.oldestOffset ?? 0,
		turnOffset: payload.turnOffset ?? 0,
		loadingOlder: false,
		// A STOPPED bar describes the run that was on screen, not the one this paint lands on.
		stopFeedback: null,
		localQueue: sameSession ? state.localQueue : readLocalQueue(sessionFile),
		// A session that was already busy when this tab arrived — a reload, a second tab, a turn
		// pi ran from the terminal — never sent its `agent_start` here, so its row would have
		// nothing to show once you look away from it. The workspace list carries every live
		// session's run state, so every paint reconciles the flags against it.
		sessions: mergeLiveFlags(state.sessions, payload.workspaces),
		queued: { steering: [], followUp: [] },
		extensions: [],
		// An extension's decorations belong to the session that was on screen.
		notices: [],
		extensionStatus: {},
		extensionWidgets: {},
		extensionTitle: null,
		// A half-typed message belongs to the workspace it was typed in.
		draft: sameWorkspace ? state.draft : "",
	};
}

/**
 * The live window: five top-level turns, held as a queue. A sixth pushes the oldest one out, so
 * a session left open all afternoon keeps the same amount of transcript in memory and the same
 * amount on screen.
 *
 * Only a turn *appended* at the tail pushes one out. Paging back is the reader asking for more,
 * and a queue that dropped what they just loaded would be the console arguing with them; the
 * window closes again on the next turn, which is what "the newest five" means.
 */
export const MAX_TURNS = 5;

function windowed(previous: ConsoleState, next: ConsoleState): ConsoleState {
	if (next.turns.length <= MAX_TURNS) return next;
	const appended = next.turns.at(-1)?.id !== previous.turns.at(-1)?.id;
	if (!appended) return next;
	const kept = next.turns.slice(-MAX_TURNS);
	return {
		...next,
		turns: kept,
		// The turns that fell out are above the window, so there is something to load again — and
		// the next page has to start where the window now does, or `载入更早` would ask for a page
		// that overlaps what is on screen.
		hasMore: true,
		pagedBack: false,
		oldestOffset: kept[0]?.offset ?? next.oldestOffset,
	};
}

export function consoleReducer(state: ConsoleState, action: Action): ConsoleState {
	switch (action.type) {
		case "hydrate": {
			const next = hydrate(state, action.payload);
			const path = next.session?.sessionFile;
			return {
				...next,
				sessions: path === undefined ? next.sessions : Object.fromEntries(
					Object.entries(next.sessions).filter(([candidate]) => candidate !== path),
				),
				connection: apiClient.mode === "bridge" ? "bridge" : "demo",
		paintedOnce: true,
			};
		}
		case "set_session":
			return hydrate(state, action.payload);
		case "begin_open":
			return { ...state, opening: action.path };
		case "end_open":
			return state.opening === null ? state : { ...state, opening: null };
		case "set_theme":
			return { ...state, theme: action.theme };
		case "set_thinking_display":
			return { ...state, thinkingDisplay: action.mode };
		case "set_sidebar_collapsed":
			return { ...state, sidebarCollapsed: action.collapsed };
		case "set_inspector":
			return { ...state, inspector: action.panel };
		case "set_settings_open":
			return { ...state, settingsOpen: action.open };
		case "set_connection":
			return { ...state, connection: action.connection };
		case "set_queue":
			return { ...state, queued: { steering: action.steering, followUp: action.followUp } };
		case "mark_session_seen":
			return { ...state, sessions: Object.fromEntries(Object.entries(state.sessions).filter(([path]) => path !== action.path)) };
		case "flag_session":
			return {
				...state,
				sessions: { ...state.sessions, [action.path]: { state: action.state, at: Date.now(), cwd: action.cwd } },
			};
		case "set_projects":
			return { ...state, projects: action.projects };
		case "set_workspaces":
			return {
				...state,
				workspaces: action.workspaces,
				sessions: mergeLiveFlags(state.sessions, action.workspaces),
			};
		case "begin_command_turn": {
			const turn = newTurn(nextTurnIndex(state), action.prompt);
			return windowed(state, {
				...state,
				turns: [...state.turns, turn],
				activeTurnId: turn.id,
				pendingEchoTurnId: turn.id,
			});
		}
		case "command_failed": {
			const pending = state.pendingEchoTurnId;
			if (pending === null) return state;
			return {
				...state,
				turns: state.turns.filter((turn) => turn.id !== pending),
				activeTurnId: state.activeTurnId === pending ? null : state.activeTurnId,
				pendingEchoTurnId: null,
				running: false,
			};
		}
		case "set_draft":
			return { ...state, draft: action.draft };
		case "set_running":
			return { ...state, running: action.running };
		case "set_stats":
			return { ...state, stats: action.stats };
		case "set_model":
			return { ...state, session: state.session ? { ...state.session, model: action.model } : state.session };
		case "set_thinking":
			return {
				...state,
				session: state.session ? { ...state.session, thinkingLevel: action.level } : state.session,
			};
		case "set_auto_compaction":
			return {
				...state,
				session: state.session ? { ...state.session, autoCompactionEnabled: action.enabled } : state.session,
			};
		case "set_auto_retry":
			return {
				...state,
				session: state.session ? { ...state.session, autoRetryEnabled: action.enabled } : state.session,
			};
		case "set_queue_mode":
			return {
				...state,
				session: state.session
					? {
							...state.session,
							...(action.steering !== undefined ? { steeringMode: action.steering } : {}),
							...(action.followUp !== undefined ? { followUpMode: action.followUp } : {}),
						}
					: state.session,
			};
		case "rename_session":
			return {
				...state,
				session:
					state.session?.sessionFile === action.path ? { ...state.session, sessionName: action.name } : state.session,
				projects: state.projects.map((project) => ({
					...project,
					sessions: project.sessions.map((session) =>
						session.path === action.path ? { ...session, name: action.name } : session,
					),
				})),
			};
		case "dismiss_extension":
			return { ...state, extensions: state.extensions.filter((request) => request.id !== action.id) };
		case "dismiss_notice":
			return { ...state, notices: state.notices.filter((notice) => notice.id !== action.id) };
		case "set_extension_status": {
			const status = { ...state.extensionStatus };
			if (action.text === null || action.text.trim() === "") delete status[action.key];
			else status[action.key] = action.text;
			return { ...state, extensionStatus: status };
		}
		case "set_extension_widget": {
			const widgets = { ...state.extensionWidgets };
			if (action.lines === null) delete widgets[action.key];
			else widgets[action.key] = action.lines;
			return { ...state, extensionWidgets: widgets };
		}
		case "set_extension_title":
			return { ...state, extensionTitle: action.title };
		case "set_config_changed":
			return { ...state, configChangedAt: action.at };
		case "set_auth":
			return { ...state, auth: action.auth, authKnown: true };
		case "set_pending":
			return { ...state, pending: action.pending };
		case "set_process":
			return { ...state, process: action.process };
		case "set_config_stale":
			return { ...state, configStale: action.stale };
		case "set_loading_older":
			return { ...state, loadingOlder: action.loading };
		case "set_stop_feedback":
			return { ...state, stopFeedback: action.text };
		case "set_preflight":
			return { ...state, preflight: action.report };
		case "toggle_preflight":
			return { ...state, preflightOpen: !state.preflightOpen };
		case "dismiss_preflight":
			return { ...state, preflightDismissed: true };
		case "send_failed":
			return failSend(state, action.text, action.reason);
		case "queue_add":
			return { ...state, localQueue: [...state.localQueue, action.item] };
		case "queue_remove":
			return { ...state, localQueue: state.localQueue.filter((item) => item.id !== action.id) };
		case "queue_update":
			return {
				...state,
				localQueue: state.localQueue.map((item) => (item.id === action.id ? { ...item, text: action.text } : item)),
			};
		case "queue_clear":
			return { ...state, localQueue: [] };
		case "prepend_older": {
			// A page has to reach further back than what is painted. Two requests for one offset,
			// or an answer that arrives after a repaint moved the edge, would otherwise paste the
			// same turns in twice.
			if (action.oldestOffset >= state.oldestOffset) return state;
			// Ids from the older page would collide with the painted ones, so they are rebased.
			// Indices are not: each turn carries the number its own page gave it, which counts
			// from the start of the conversation.
			const older = turnsFromMessages(
				action.messages,
				action.compactions,
				action.turnOffset,
				action.oldestOffset,
			).map(
				(turn, index) => ({ ...turn, id: `turn_${action.oldestOffset}_${index + 1}` }),
			);
			/**
			 * Paging cuts turns at message boundaries, and a cut through the middle of a turn
			 * leaves the user's question at the end of the older page and the work it produced at
			 * the head of the newer one. The two halves carry the same number by construction, so
			 * they are one turn: the head keeps its id — the live run may still be writing into it
			 * — and inherits the question the older page brought.
			 */
			const tail = older.at(-1);
			// The fold marker above a page is not a turn and never carries a question: joining it
			// to a cut turn would leave two rows numbered the same, which is what invariant 10
			// forbids. A cut turn is always the first row with an id of its own.
			const head = state.turns.find((turn) => turn.id !== "turn_compaction");
			const cutTurn =
				tail !== undefined && head !== undefined && head.userPrompt === "" && head.index === tail.index
					? {
							...head,
							userPrompt: tail.userPrompt,
							startedAt: tail.startedAt,
							entries: [...tail.entries, ...head.entries],
						}
					: null;
			return {
				...state,
				turns:
					cutTurn === null
						? [...older, ...state.turns]
						: [
								...older.slice(0, -1),
								// In place, so a fold marker above the cut turn stays above it.
								...state.turns.map((turn) => (turn === head ? cutTurn : turn)),
							],
				hasMore: action.hasMore,
				oldestOffset: action.oldestOffset,
				// The reader has been back at least once: the top of the list may say it is the top.
				pagedBack: true,
			};
		}
		case "apply_event":
			return windowed(state, applyEvent(state, action.event));
		case "apply_events":
			return windowed(state, applyEvents(state, action.events));
	}
}
