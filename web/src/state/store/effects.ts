/**
 * The streaming half of the store: the frame-batched dispatch every command goes through,
 * and the effects that keep the painted session in step with the bridge — the initial load,
 * the event subscription, the demo transport's reconnect loop, and what a browser remembers
 * between paints.
 */

import { useCallback, useEffect, useMemo, useRef } from "react";
import { apiClient } from "../../api/client.ts";
import type { BootstrapPayload, PiEvent } from "../../api/types.ts";
import type { ConsoleStore, StateCell } from "./actions.ts";
import { createEventBatcher, type EventBatcher } from "./event-batch.ts";
import { connectedStatus, mayTalkToBridge } from "../model/bridge-gate.ts";
import { notifyCompletedTurn } from "./desktop-notifications.ts";
import { lastSessionOf, writeLastSession, writeLocalQueue } from "../model/queue.ts";
import type { Action, ConsoleState } from "../model/types.ts";

/** What the page called itself before any extension renamed it; read on first use, not at import. */
let pageTitle: string | undefined;

/** #25: a tab that opened without a bridge probes for one, backing off from 5s to 30s. */
const RECONNECT_DELAY_MS = 5000;
const RECONNECT_MAX_DELAY_MS = 30_000;

/** What a command dispatches through, and the batch it keeps in order. */
export interface ConsoleDispatch {
	readonly batcher: EventBatcher;
	readonly dispatch: (action: Action) => void;
}

/**
 * The batcher every bridge event is queued in, and the dispatch that keeps it ordered.
 *
 * Anything that is not the batch itself lands after the events already queued: a repaint
 * from the bridge never overtakes a delta in flight, and a session switch never inherits
 * the tail of the session it replaces.
 */
export function useConsoleDispatch(apply: (action: Action) => void): ConsoleDispatch {
	const batcher = useMemo(() => createEventBatcher((events) => apply({ type: "apply_events", events })), [apply]);
	const dispatch = useCallback(
		(action: Action) => {
			if (action.type !== "apply_events") batcher.drain();
			apply(action);
		},
		[apply, batcher],
	);
	return { batcher, dispatch };
}

/** What the effects read and what they ask the store to do. */
export interface ConsoleEffectsOptions {
	readonly state: ConsoleState;
	readonly dispatch: ConsoleDispatch["dispatch"];
	readonly batcher: EventBatcher;
	/** Bumped by `reconnect` so the event stream is rebuilt against the new transport. */
	readonly linkEpoch: number;
	readonly store: ConsoleStore;
	/** The undelivered checks in flight, so nothing outlives the provider. */
	readonly sendTimers: StateCell<Set<ReturnType<typeof setTimeout>>>;
}

/** Start the first painted conversation only when its bridge process is not already alive. */
export function startInitialSession(
	payload: BootstrapPayload,
	mode: "bridge" | "demo",
	openSession: (cwd: string, path: string) => Promise<unknown>,
): void {
	const sessionFile = payload.state?.sessionFile;
	if (mode === "bridge" && sessionFile !== undefined && payload.process !== "running") {
		void openSession(payload.project.cwd, sessionFile);
	}
}

export function useConsoleEffects({
	state,
	dispatch,
	batcher,
	linkEpoch,
	store,
	sendTimers,
}: ConsoleEffectsOptions): void {
	const { refreshStats, refreshSessions, checkPreflight, retryBootstrap } = store.actions;
	const { flushQueue, reloadStaleConfig, bootstrapOrAnyProject } = store;

	/**
	 * What the subscription compares an event against. It outlives the render it was created
	 * in, so the painted workspace and session are read from here and not from `state`.
	 */
	const stateRef = useRef(state);
	stateRef.current = state;
	const activeCwdRef = useRef<string | null>(state.project?.cwd ?? null);
	activeCwdRef.current = state.project?.cwd ?? null;
	const activeSessionRef = useRef<string | null>(state.session?.sessionFile ?? null);
	activeSessionRef.current = state.session?.sessionFile ?? null;
	const connectionRef = useRef(state.connection);
	connectionRef.current = state.connection;
	const initialSessionStartRequested = useRef(false);

	const notifiedIds = useRef(new Set(state.notices.map((notice) => notice.id)));
	useEffect(() => {
		for (const notice of state.notices) {
			if (notifiedIds.current.has(notice.id)) continue;
			notifiedIds.current.add(notice.id);
			if (notice.id.startsWith("turn-complete-")) {
				notifyCompletedTurn(notice.message.replace(/ 对话已完成一轮$/, ""), notice.session);
			}
		}
	}, [state.notices]);

	useEffect(
		() => () => {
			for (const timer of sendTimers.current) clearTimeout(timer);
			sendTimers.current.clear();
		},
		[sendTimers],
	);


	useEffect(() => {
		document.documentElement.setAttribute("data-theme", state.theme);
	}, [state.theme]);

	// `setTitle`: an extension's title wins while it is set; clearing it restores the page's own.
	// Read lazily — this module is imported by the reducer's tests, which have no document.
	useEffect(() => {
		pageTitle ??= document.title;
		document.title = state.extensionTitle ?? pageTitle;
	}, [state.extensionTitle]);

	// Every command targets the session on screen; one place keeps the transport in step.
	useEffect(() => {
		const sessionFile = state.session?.sessionFile ?? null;
		apiClient.setSession(sessionFile);
		const cwd = state.project?.cwd;
		if (sessionFile !== null && cwd !== undefined) writeLastSession(cwd, sessionFile);
	}, [state.session?.sessionFile, state.project?.cwd]);

	/** The queue belongs to one session, so it is written back whenever either of them moves. */
	useEffect(() => {
		writeLocalQueue(state.session?.sessionFile ?? null, state.localQueue);
	}, [state.session?.sessionFile, state.localQueue]);

	/**
	 * #25: a tab that opened before the bridge existed retries on its own, backing off from
	 * five seconds to thirty, and stops for good the moment a real bridge answers.
	 */
	useEffect(() => {
		if (state.connection !== "demo") return;
		let cancelled = false;
		let delay = RECONNECT_DELAY_MS;
		let timer: ReturnType<typeof setTimeout> | undefined;
		const schedule = (): void => {
			timer = setTimeout(() => {
				void retryBootstrap()
					.catch(() => undefined)
					.then(() => {
						// A bridge that answers stops the polling for good, and says so once. Only a
						// probe that still lands on the demo transport is worth another try.
						if (apiClient.mode === "bridge") {
							dispatch({ type: "set_stop_feedback", text: "已连接 bridge" });
							return;
						}
						if (cancelled) return;
						delay = Math.min(delay * 2, RECONNECT_MAX_DELAY_MS);
						schedule();
					});
			}, delay);
		};
		schedule();
		return () => {
			cancelled = true;
			if (timer !== undefined) clearTimeout(timer);
		};
	}, [state.connection, retryBootstrap, dispatch]);

	useEffect(() => {
		let cancelled = false;
		// The password question comes first: without the cookie, every other call is a 401 and
		// the console would have nothing to paint anyway.
		void apiClient
			.auth()
			.catch(() => ({ required: false, authenticated: true }))
			.then((auth) => {
				if (cancelled) return undefined;
				dispatch({ type: "set_auth", auth });
				if (auth.required && !auth.authenticated) return undefined;
				// No bridge yet is not an error: `bootstrap` falls back to the demo transport,
				// so the console paints something explorable instead of an empty frame.
				return bootstrapOrAnyProject();
			})
			.then((payload) => {
				if (cancelled || payload === undefined) return;
				apiClient.setWorkspace(payload.project.cwd);
				// The file on disk is the whole of what a load needs: transcript, title, paging,
				// the model and reasoning menus (the payload carries them), the commands. Starting
				// pi is a separate, slow thing — MCP servers, a second at best — that no part of
				// the page reads: every action that needs a process asks for one (a prompt opens
				// the session, a model change opens it, a new one starts with the click). Gating
				// the paint on it put every cold load behind a full pi boot, and the boot also
				// rewrote the session file, which invalidated the read cache and made the next
				// load re-parse it.
				dispatch({ type: "hydrate", payload });
				// Which transport answered is a fact about the link, so the effects say it: the reducer
				// paints the conversation and nothing else.
				dispatch({ type: "set_connection", connection: connectedStatus(apiClient.mode) });
				// After the payload paints, never before it: the check is the second thing to read.
				void checkPreflight();
				if (apiClient.mode === "bridge") {
					void apiClient.syncProviderModels().catch(() => ({ changed: false }));
				}
				if (!initialSessionStartRequested.current) {
					initialSessionStartRequested.current = true;
					startInitialSession(payload, apiClient.mode, store.actions.openSession);
				}
			})
			.catch(() => {
				// Even the demo could not paint: show the console's empty state, not a blank page.
				if (!cancelled) dispatch({ type: "set_auth", auth: { required: false, authenticated: true } });
			});
		return () => {
			cancelled = true;
		};
	}, [bootstrapOrAnyProject, checkPreflight, dispatch]);

	/**
	 * Whether this tab may hold the stream: the password question, and nothing else.
	 *
	 * The session used to be part of this, and switching one tore the `EventSource` down and
	 * built another — the frames that arrived while the replacement connected were dropped, and
	 * a turn running in the session being left went silent in the sidebar that was reporting it.
	 */
	const streamable = mayTalkToBridge(state);

	useEffect(() => {
		if (!streamable) return;
		const unsubscribe = apiClient.subscribe((event, workspace, session) => {
			if (event.type === "workspaces_changed") {
				void apiClient.workspaces().then((list) => dispatch({ type: "set_workspaces", workspaces: list }));
				return;
			}
			if (event.type === "sessions_changed") {
				// A session was created, renamed or deleted, here or in another tab: every
				// workspace's list may be stale, and the one on screen may have lost its session.
				void refreshSessions().then(async (projects) => {
					if (event.workspace !== activeCwdRef.current) return;
					const painted = stateRef.current.session?.sessionFile;
					const stillListed = projects.some((project) =>
						project.sessions.some((entry) => entry.path === painted),
					);
					if (painted === undefined || stillListed) return;
					apiClient.setSession(lastSessionOf(activeCwdRef.current ?? "", projects, stateRef.current.workspaces));
					const payload = await apiClient.bootstrap();
					dispatch({ type: "set_session", payload });
				});
				return;
			}
			if (event.type === "extension_ui_request") {
				// pi sends a dialog once. A session this tab is not painting still has to be
				// answerable, so the request carries the session it came from.
				batcher.push(session === undefined ? event : ({ ...event, session } as PiEvent));
				return;
			}
			// The bridge streams every session; only the painted one may mutate this state.
			if (workspace !== undefined && workspace !== activeCwdRef.current) return;
			if (session !== undefined && session !== activeSessionRef.current) {
				// Another session of the same workspace is running: its frames only feed the
				// sidebar's background dot, so a left-behind session keeps reporting progress.
				if (session !== undefined && workspace !== undefined) {
					if (event.type === "agent_start") {
						dispatch({ type: "flag_session", path: session, cwd: workspace, state: "running" });
					} else if (event.type === "agent_settled") {
						dispatch({ type: "flag_session", path: session, cwd: workspace, state: "done" });
					}
				}
				return;
			}
			// The bridge's own bookkeeping frames are not session events.
			if (event.type === "config_changed") {
				dispatch({ type: "set_config_changed", at: Date.now() });
				return;
			}
			// One dispatch per frame: a token stream is faster than the screen.
			batcher.push(event);
			if (event.type === "message_update" && event.assistantMessageEvent.type === "thinking_end") {
				// Context usage is meaningful as soon as the model finishes reasoning; do not make
				// the inspector wait for the final answer and all tool work to settle.
				void refreshStats();
			}
			if (event.type === "agent_settled") {
				void refreshStats();
				void refreshSessions();
				// #11, #16: what was waiting for this turn — a queued prompt, a config reload — is due now.
				void flushQueue();
				void reloadStaleConfig();
			} else if (event.type === "session_info_changed") {
				void refreshSessions();
			}
		}, (up) => {
			const wasDown = connectionRef.current === "reconnecting";
			if (up) dispatch({ type: "set_connection", connection: connectedStatus(apiClient.mode) });
			else if (apiClient.mode === "bridge") dispatch({ type: "set_connection", connection: "reconnecting" });

			if (up && wasDown) {
				// The process behind the stream may have restarted: repaint from it rather than
				// leave the transcript showing a session that no longer exists.
				void apiClient
					.bootstrap()
					.then((payload) => dispatch({ type: "set_session", payload }))
					.catch(() => undefined);
			}
		});
		return unsubscribe;
	}, [batcher, dispatch, flushQueue, refreshSessions, refreshStats, reloadStaleConfig, streamable, linkEpoch]);
}
