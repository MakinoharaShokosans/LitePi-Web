/**
 * The console's commands: the seam to the bridge that the rest of the store reads, grouped
 * by the subject it moves — what a send became, a config write, the panels' own reads.
 *
 * They are built once per provider and render nothing: a command reads the state of the
 * latest render through the cells it was handed, so its identity never changes and a panel
 * can depend on one command without depending on the whole console state. What makes a
 * session on screen — the bootstrap, the startup check, the session lifecycle — is
 * `paint/index.ts`; this module assembles the two into the object the panels see.
 */

import { apiClient, type PromptOptions } from "../../api/client.ts";
import type { BootstrapPayload } from "../../api/types.ts";
import type { ConsoleActions } from "../console-store.tsx";
import { createPaintActions } from "./paint/index.ts";
import { newQueueItem } from "../model/queue.ts";
import { errorMessage } from "../../api/errors.ts";
import type { Action, ConsoleState } from "../model/types.ts";

/** How long a send may stay unacknowledged before the console calls it undelivered. */
const UNDELIVERED_MS = 3000;

/** One piece of provider state a command reads at call time instead of closing over it. */
export interface StateCell<T> {
	current: T;
}

/**
 * The cells the commands read: the state of the latest render, and the guards that stop two
 * settles from sending the same queue item or restarting pi twice.
 */
export interface ConsoleActionCells {
	/** Actions read the latest state through it, which is what keeps their identity stable. */
	readonly state: StateCell<ConsoleState>;
	/** Whether a turn runs; a send reads it to choose between pi and the local queue (#11). */
	readonly running: StateCell<boolean>;
	/** Set while the local queue is being sent, so two settles cannot send the same item twice. */
	readonly flushing: StateCell<boolean>;
	/** Set while pi is being restarted for a pending config, for the same reason. */
	readonly reloading: StateCell<boolean>;
	/** The undelivered checks in flight, so nothing outlives the provider. */
	readonly sendTimers: StateCell<Set<ReturnType<typeof setTimeout>>>;
}

/** What a command needs from the provider to exist at all. */
export interface ConsoleStoreWiring {
	/** Applies one reducer action; the provider drains the event batch before it. */
	readonly dispatch: (action: Action) => void;
	readonly cells: ConsoleActionCells;
	/** Rebuilds the event stream: `reconnect` may be talking to a different transport now. */
	readonly rebuildStream: () => void;
}

/** The commands, plus the few pieces the effects ask for when an event makes them due. */
export interface ConsoleStore {
	readonly actions: ConsoleActions;
	/** Sends the next queued follow-up; the end of a turn asks for it (#11). */
	readonly flushQueue: () => Promise<void>;
	/** Applies a config written while a turn ran, now that the turn is over (#16). */
	readonly reloadStaleConfig: () => Promise<void>;
	/** The bootstrap call a tab makes for "whatever project it was on". */
	readonly bootstrapOrAnyProject: () => Promise<BootstrapPayload>;
}

/** Builds the commands once: the provider keeps the result for the life of the page. */
export function createConsoleStore({ dispatch, cells, rebuildStream }: ConsoleStoreWiring): ConsoleStore {
	const { state: stateRef, running: runningRef, flushing: flushingRef, reloading: reloadingRef, sendTimers } =
		cells;
	const paint = createPaintActions({ client: apiClient, dispatch, state: stateRef, rebuildStream });

	// ---------------------------------------------------------------------------
	// Sending a prompt
	// ---------------------------------------------------------------------------

	/**
	 * Sends one prompt to pi, and is the only place that decides what a send became.
	 *
	 * The run state is pi's to report (#9): a send only marks `pending`, the first
	 * `agent_start` turns that into `running`, and a request that fails — or one nobody
	 * answered within three seconds — goes back to idle with the text restored and the
	 * reason in the transcript. Returns whether the bridge accepted it.
	 *
	 * `target` names the conversation this send belongs to when the caller had to create it
	 * first: a project with no session at all is sent into a file the console does not hold in
	 * `stateRef` yet, and without a name the send would have no session to belong to.
	 */
	const deliverPrompt = async (text: string, options?: PromptOptions, target?: string): Promise<boolean> => {
		const images = options?.images ?? [];
		const files = options?.files ?? [];
		const trimmed = text.trim();
		if (trimmed.length === 0 && images.length === 0 && files.length === 0) return false;
		// Which conversation this send belongs to. A switch does not cancel a send in flight, so
		// its failure and its undelivered timer must land on the session that asked for it: the
		// timer used to clear the *next* session's pending flag, and a late failure marked the
		// turn now on screen as failed and put this text back in its composer. `null` is a name
		// too: "no session yet" is a state a late answer can fail to recognise.
		const painted = target ?? stateRef.current.session?.sessionFile ?? null;
		const stillPainted = (): boolean => (stateRef.current.session?.sessionFile ?? null) === painted;
		dispatch({ type: "set_draft", draft: "" });
		dispatch({ type: "set_pending", pending: true });
		// A command is worth a row of its own: pi answers a template by running its expanded
		// text, so without this the typed `/command` would never appear in the transcript.
		const command = options?.behavior === undefined && trimmed.startsWith("/");
		if (command) dispatch({ type: "begin_command_turn", prompt: trimmed });

		/** The bridge answered: from here only pi's own frames can end the pending state. */
		let accepted = false;
		const timer = setTimeout(() => {
			sendTimers.current.delete(timer);
			if (!stillPainted()) return;
			if (!stateRef.current.pending) return;
			// An answer without an `agent_start` — a steer, or a prompt pi queued — was still
			// delivered; the silence is what makes a send undelivered.
			if (accepted) dispatch({ type: "set_pending", pending: false });
			else dispatch({ type: "send_failed", text: trimmed, reason: "3 秒内没有收到 pi 的响应" });
		}, UNDELIVERED_MS);
		sendTimers.current.add(timer);

		try {
			await apiClient.prompt(trimmed, {
				...(images.length > 0 ? { images } : {}),
				...(files.length > 0 ? { files } : {}),
				...(options?.behavior === undefined ? {} : { behavior: options.behavior }),
			});
			accepted = true;
			return true;
		} catch (error) {
			clearTimeout(timer);
			sendTimers.current.delete(timer);
			if (!stillPainted()) return false;
			if (command) dispatch({ type: "command_failed" });
			dispatch({ type: "send_failed", text: trimmed, reason: errorMessage(error, "请求未送达 bridge") });
			return false;
		}
	};

	const sendPrompt = async (text: string, options?: PromptOptions): Promise<void> => {
		const trimmed = text.trim();
		const images = options?.images ?? [];
		const files = options?.files ?? [];
		if (trimmed.length === 0 && images.length === 0 && files.length === 0) return;

		// #8: a project with no session at all has no file to prompt into; the bridge names
		// one only after pi starts, so the send creates the session it is about to use.
		let busy = runningRef.current;
		/** The conversation this send created, when the project had none to send into. */
		let created: string | undefined;
		if (stateRef.current.session === null) {
			try {
				const payload = await apiClient.newSession();
				created = payload.state?.sessionFile;
				apiClient.setSession(created ?? null);
				dispatch({ type: "set_session", payload });
			} catch (error) {
				// Nothing was sent, so the composer keeps what the operator typed.
				dispatch({ type: "set_pending", pending: false });
				dispatch({ type: "set_running", running: false });
				dispatch({ type: "send_failed", text: trimmed, reason: errorMessage(error, "新会话创建失败") });
				return;
			}
			// The session just created is new, so nothing runs in it yet.
			busy = false;
		}

		// #11: while a turn runs, a prompt either steers into it at once or waits here.
		if (busy && (options?.behavior ?? "followUp") !== "steer") {
			dispatch({ type: "set_draft", draft: "" });
			dispatch({ type: "queue_add", item: newQueueItem(trimmed, "followUp", { images, files }) });
			return;
		}

		await deliverPrompt(trimmed, options, created);
	};

	/**
	 * Sends the next queued follow-up, in the order they were typed.
	 *
	 * One item per turn: the send starts a turn of its own, and the settle of that turn
	 * asks for the next one. A second settle for the same turn therefore cannot skip a row,
	 * and an item that fails leaves the rest where they are instead of racing past it.
	 */
	const flushQueue = async (): Promise<void> => {
		if (flushingRef.current) return;
		const item = stateRef.current.localQueue.find((candidate) => candidate.mode === "followUp");
		if (item === undefined) return;
		flushingRef.current = true;
		try {
			dispatch({ type: "queue_remove", id: item.id });
			await deliverPrompt(item.text, {
				...(item.images !== undefined ? { images: item.images } : {}),
				...(item.files !== undefined ? { files: item.files } : {}),
			});
		} finally {
			flushingRef.current = false;
		}
	};

	// ---------------------------------------------------------------------------
	// A config written while a turn ran (#16)
	// ---------------------------------------------------------------------------

	/** A reload pi confirmed: the files and the running process agree again. */
	const applyReload = (payload: BootstrapPayload): void => {
		apiClient.setSession(payload.state?.sessionFile ?? null);
		dispatch({ type: "set_session", payload });
		dispatch({ type: "set_workspaces", workspaces: payload.workspaces });
		dispatch({ type: "set_config_stale", stale: false });
	};

	/**
	 * #16: a config written while a turn ran is applied when that turn ends. Restarting pi
	 * mid-turn would cut the answer in half, so the settle is the only safe moment.
	 */
	const reloadStaleConfig = async (): Promise<void> => {
		if (!stateRef.current.configStale || reloadingRef.current) return;
		reloadingRef.current = true;
		try {
			applyReload(await apiClient.reloadModels());
		} catch (error) {
			// Still stale: the marker stays up until pi reads the files.
			dispatch({ type: "set_stop_feedback", text: `配置未能重载 · ${errorMessage(error, "重载失败")}` });
		} finally {
			reloadingRef.current = false;
		}
	};

	// ---------------------------------------------------------------------------
	// The commands
	// ---------------------------------------------------------------------------

	/**
	 * What the provider hands the panels. Deliberately state-free: every command reads the
	 * latest state through `stateRef`, so panels can depend on a command without depending
	 * on the whole console state.
	 */
	const actions: ConsoleActions = {
		...paint.commands,

		toggleTheme: () => dispatch({ type: "set_theme", theme: stateRef.current.theme === "light" ? "dark" : "light" }),
		setThinkingDisplay: (mode) => dispatch({ type: "set_thinking_display", mode }),
		setSidebarCollapsed: (collapsed) => dispatch({ type: "set_sidebar_collapsed", collapsed }),
		setInspector: (panel) => dispatch({ type: "set_inspector", panel }),
		setSettingsOpen: (open) => dispatch({ type: "set_settings_open", open }),
		setDraft: (draft) => dispatch({ type: "set_draft", draft }),
		togglePreflight: () => dispatch({ type: "toggle_preflight" }),
		dismissPreflight: () => dispatch({ type: "dismiss_preflight" }),
		dismissExtension: (id) => dispatch({ type: "dismiss_extension", id }),
		dismissNotice: (id) => dispatch({ type: "dismiss_notice", id }),
		respondExtension: async (response) => {
			const request = stateRef.current.extensions.find((candidate) => candidate.id === response.id);
			dispatch({ type: "dismiss_extension", id: response.id });
			await apiClient.respondExtension(
				request?.session === undefined ? response : { ...response, session: request.session },
			);
		},

		sendPrompt,
		resend: (text) => sendPrompt(text, {}),
		clearQueue: async () => {
			await apiClient.clearQueue();
			dispatch({ type: "set_queue", steering: [], followUp: [] });
		},
		abortRun: async () => {
			try {
				await apiClient.abort();
			} catch {
				// #9: a bridge that never took the abort cannot have stopped the turn, so
				// the bar stays up instead of the console pretending the run is over.
				dispatch({ type: "set_stop_feedback", text: "中止请求未送达 · 回合可能仍在运行" });
				return;
			}
			dispatch({ type: "set_running", running: false });
		},
		reloadModels: async () => {
			applyReload(await apiClient.reloadModels());
		},

		// --- runtime switches (#16) ---
		setModel: async (model) => {
			const chosen = await apiClient.setModel(model.provider, model.id);
			dispatch({ type: "set_model", model: chosen });
		},
		setThinking: async (level) => {
			await apiClient.setThinking(level);
			dispatch({ type: "set_thinking", level });
		},
		compact: async () => {
			await apiClient.compact();
			await paint.commands.refreshStats();
		},
		setAutoCompaction: async (enabled) => {
			await apiClient.setAutoCompaction(enabled);
			dispatch({ type: "set_auto_compaction", enabled });
		},
		setAutoRetry: async (enabled) => {
			await apiClient.setAutoRetry(enabled);
			dispatch({ type: "set_auto_retry", enabled });
		},
		abortRetry: async () => {
			await apiClient.abortRetry();
		},
		setSteeringMode: async (mode) => {
			await apiClient.setSteeringMode(mode);
			dispatch({ type: "set_queue_mode", steering: mode });
		},
		setFollowUpMode: async (mode) => {
			await apiClient.setFollowUpMode(mode);
			dispatch({ type: "set_queue_mode", followUp: mode });
		},

		// --- the panels' own reads ---
		listFiles: () => apiClient.files(),
		openFolder: () => apiClient.openFolder(),
		providers: () => apiClient.providers(),
		settings: (scope) => apiClient.settings(scope),
		saveSettings: async (scope, patch) => {
			const snapshot = await apiClient.saveSettings(scope, patch);
			// pi reads the file once, at startup: the marker says "written, not loaded".
			dispatch({ type: "set_config_stale", stale: true });
			return snapshot;
		},
		projectConfig: () => apiClient.projectConfig(),
		projectFile: (path) => apiClient.projectFile(path),
		skills: () => apiClient.skills(),
		skill: (path) => apiClient.skill(path),
		browse: (path) => apiClient.browse(path),
		// #16: the files are written, but the painted session keeps running the old ones.
		saveProvider: async (input) => {
			const snapshot = await apiClient.saveProvider(input);
			dispatch({ type: "set_config_stale", stale: true });
			return snapshot;
		},
		probeProvider: (provider) => apiClient.probeProvider(provider),
		removeProvider: async (id) => {
			const snapshot = await apiClient.removeProvider(id);
			dispatch({ type: "set_config_stale", stale: true });
			return snapshot;
		},
		setProviderKey: async (provider, key) => {
			const snapshot = await apiClient.setProviderKey(provider, key);
			dispatch({ type: "set_config_stale", stale: true });
			return snapshot;
		},
		signOutProvider: async (provider) => {
			const snapshot = await apiClient.signOutProvider(provider);
			dispatch({ type: "set_config_stale", stale: true });
			return snapshot;
		},

		// --- authentication (#2) ---
		login: async (password) => {
			await apiClient.login(password);
			dispatch({ type: "set_auth", auth: { required: true, authenticated: true } });
			await paint.reloadFromBridge();
		},
		logout: async () => {
			await apiClient.logout();
			dispatch({ type: "set_auth", auth: { required: true, authenticated: false } });
		},

		// --- the local queue (#11) ---
		queueRemove: (id) => dispatch({ type: "queue_remove", id }),
		queueUpdate: (id, text) => dispatch({ type: "queue_update", id, text }),
		queueClear: () => dispatch({ type: "queue_clear" }),
		queueFlush: async () => {
			const state = stateRef.current;
			// A running turn gets the queue as it ends; asking now must not cut in front of it.
			if (state.running || state.pending) return;
			await flushQueue();
		},

		// --- turn review (#13) ---
		loadDiff: (paths) => apiClient.diff(paths),
		revert: async (paths) => {
			await apiClient.revert(paths);
		},
	};

	return {
		actions,
		flushQueue,
		reloadStaleConfig,
		bootstrapOrAnyProject: paint.bootstrapOrAnyProject,
	};
}
