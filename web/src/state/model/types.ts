/**
 * The console's state shape, the actions that move it, and the state a tab opens with.
 *
 * Types and one literal only: no renderer, so a reducer test can load this module directly.
 */

import type {
	AuthState,
	BootstrapPayload,
	CommandInfo,
	CompactionRecord,
	ExtensionRequest,
	ImageAttachment,
	ModelChoice,
	PiEvent,
	PiMessage,
	PreflightReport,
	ProjectInfo,
	ProjectSessions,
	QueueMode,
	SessionState,
	SessionStats,
	Theme,
	ThinkingLevel,
	Turn,
	WorkspaceInfo,
} from "../../api/types.ts";

export type ThinkingDisplayMode = "collapsed" | "expanded" | "hidden";

/**
 * What the console knows about the link.
 *
 * `connecting` is the state of a page that has not heard an answer yet: a fresh tab, not a
 * broken one. It exists because the initial value used to be `reconnecting`, so every load
 * could paint "连接断开了，后台可能已退出" over a bridge that had simply not been asked yet.
 */
export type ConnectionStatus = "connecting" | "bridge" | "demo" | "reconnecting";

/** Which read-only panel the right drawer shows; `null` keeps the drawer closed. */
export type InspectorPanel = "session" | "files" | "extension";

/** A notification an extension pushed; `count` folds repeats of the same words. */
export interface ExtensionNotice {
	id: string;
	message: string;
	notifyType?: "info" | "warning" | "error";
	session?: string;
	/** How many identical notifications this row stands for. */
	count: number;
}

export interface ConsoleState {
	theme: Theme;
	thinkingDisplay: ThinkingDisplayMode;
	sidebarCollapsed: boolean;
	/** The drawer's content; `null` means no drawer, so one click never opens a wrong panel. */
	inspector: InspectorPanel | null;
	/** The settings dialog, open from the top bar or Ctrl+, and closed the same way. */
	settingsOpen: boolean;
	connection: ConnectionStatus;
	/** Every workspace with a running pi process behind it. */
	workspaces: WorkspaceInfo[];
	project: ProjectInfo | null;
	projects: ProjectSessions[];
	session: SessionState | null;
	models: ModelChoice[];
	thinkingLevels: ThinkingLevel[];
	commands: CommandInfo[];
	stats: SessionStats | null;
	turns: Turn[];
	activeTurnId: string | null;
	/**
	 * Turn a slash command was painted into. pi echoes the expanded template as a user
	 * message; without this id the transcript would open a second turn for the same send.
	 */
	pendingEchoTurnId: string | null;
	running: boolean;
	/** Queued prompts as pi holds them, so the composer can name and clear them. */
	queued: { steering: string[]; followUp: string[] };
	/** Per-session run state, so the sidebar can show background work and how it ended. */
	sessions: Record<string, SessionFlag>;
	draft: string;
	/** Dialogs an extension is waiting on, oldest first; pi sends them one at a time. */
	extensions: ExtensionRequest[];
	/** Notifications, newest last. They are events, not slots: they come and go on their own. */
	notices: ExtensionNotice[];
	/** `setStatus(key, text)`: a line an extension owns until it writes an empty text. */
	extensionStatus: Record<string, string>;
	/** `setWidget(key, lines)`: a panel's text, until the extension clears the key. */
	extensionWidgets: Record<string, string[]>;
	/** `setTitle`: the window title an extension asked for, until it clears it. */
	extensionTitle: string | null;
	/** When the provider config last changed, so panels can say "已更新,请查看". */
	configChangedAt: number | null;
	/**
	 * True once a payload has been painted at all. The boot screen waits for this: before it the
	 * shell can only draw the absence of an answer, not the answer.
	 */
	paintedOnce: boolean;
	/** Whether this bridge asks for a password and this tab has given it. */
	auth: AuthState;
	/**
	 * Whether `auth` came from the bridge yet. Nothing is painted before it does: a console
	 * drawn for a tab that turns out to need a password is a screenful of 401s.
	 */
	authKnown: boolean;
	/** A send that has not been acknowledged by pi yet; never a run state. */
	pending: boolean;
	/** Whether the painted session has a pi process; `stopped` reads its transcript from file. */
	process: "stopped" | "running";
	/** True once a page of older turns has been prepended, so the top of the list can say so. */
	pagedBack: boolean;
	/** Older turns exist behind the ones painted (see `loadOlder`). */
	hasMore: boolean;
	oldestOffset: number;
	/** User messages the session holds before the painted page, so `#N` is absolute. */
	turnOffset: number;
	loadingOlder: boolean;
	/** The session runs on config older than the files on disk. */
	configStale: boolean;
	/** Prompts waiting for this turn to end; held here, so they survive a stopped process. */
	localQueue: QueueItem[];
	/** Why the painted session stopped, shown as a bar over the transcript. */
	stopFeedback: string | null;
	/**
	 * The session being opened whose pi process has not answered yet.
	 *
	 * Its transcript is already on screen (read from the file), so this is not a loading
	 * screen: it is the one line that tells an operator why the model menu is still empty.
	 */
	opening: string | null;
	/** The bridge's last startup check, or null before the first answer. */
	preflight: PreflightReport | null;
	preflightOpen: boolean;
	/** The operator closed the strip; it stays closed until the page reloads. */
	preflightDismissed: boolean;
}

/** One prompt the operator queued while a turn was running. */
export interface QueueItem {
	id: string;
	text: string;
	images?: ImageAttachment[];
	files?: string[];
	/** `steer` goes into the running turn at once and cannot be taken back. */
	mode: "steer" | "followUp";
	at: number;
}

/** What the sidebar remembers about a session it is not painting. */
export interface SessionFlag {
	state: "running" | "done" | "error";
	at: number;
	/** Owning workspace, so a workspace that stops running clears its session's dot. */
	cwd: string;
}

export type Action =
	| { type: "hydrate"; payload: BootstrapPayload }
	| { type: "set_theme"; theme: Theme }
	| { type: "set_thinking_display"; mode: ThinkingDisplayMode }
	| { type: "set_sidebar_collapsed"; collapsed: boolean }
	| { type: "set_inspector"; panel: InspectorPanel | null }
	| { type: "set_settings_open"; open: boolean }
	| { type: "set_connection"; connection: ConnectionStatus }
	| { type: "set_projects"; projects: ProjectSessions[] }
	| { type: "set_workspaces"; workspaces: WorkspaceInfo[] }
	| { type: "set_session"; payload: BootstrapPayload }
	| { type: "set_draft"; draft: string }
	/** A slash command is shown before pi answers: it may expand into a whole prompt. */
	| { type: "begin_command_turn"; prompt: string }
	/** The bridge refused the command, so the row it painted never happened. */
	| { type: "command_failed" }
	| { type: "set_running"; running: boolean }
	| { type: "set_stats"; stats: SessionStats }
	| { type: "set_model"; model: ModelChoice }
	| { type: "set_thinking"; level: ThinkingLevel }
	| { type: "set_auto_compaction"; enabled: boolean }
	| { type: "set_auto_retry"; enabled: boolean }
	| { type: "set_queue_mode"; steering?: QueueMode; followUp?: QueueMode }
	| { type: "rename_session"; path: string; name: string }
	| { type: "set_queue"; steering: string[]; followUp: string[] }
	| { type: "mark_session_seen"; path: string }
	/** Run state of a session this tab is not painting, taken straight from its events. */
	| { type: "flag_session"; path: string; cwd: string; state: SessionFlag["state"] }
	| { type: "dismiss_extension"; id: string }
	| { type: "dismiss_notice"; id: string }
	| { type: "set_extension_status"; key: string; text: string | null }
	| { type: "set_extension_widget"; key: string; lines: string[] | null }
	| { type: "set_extension_title"; title: string | null }
	/** The bridge wrote `models.json`/`auth.json`, here or in another tab. */
	| { type: "set_config_changed"; at: number }
	| { type: "set_auth"; auth: AuthState }
	| { type: "set_pending"; pending: boolean }
	| { type: "set_process"; process: "stopped" | "running" }
	| { type: "set_config_stale"; stale: boolean }
	| { type: "set_loading_older"; loading: boolean }
	| { type: "set_stop_feedback"; text: string | null }
	| { type: "begin_open"; path: string }
	| { type: "end_open" }
	| { type: "set_preflight"; report: PreflightReport; /** True when the operator asked for this run. */ refresh?: boolean }
	| { type: "toggle_preflight" }
	| { type: "dismiss_preflight" }
	/** The send never reached pi: idle again, text back in the composer, a card in the turn. */
	| { type: "send_failed"; text: string; reason: string }
	| { type: "queue_add"; item: QueueItem }
	| { type: "queue_remove"; id: string }
	| { type: "queue_update"; id: string; text: string }
	| { type: "queue_clear" }
	| {
			type: "prepend_older";
			messages: PiMessage[];
			compactions: CompactionRecord[];
			hasMore: boolean;
			oldestOffset: number;
			turnOffset: number;
	  }
	| { type: "apply_event"; event: PiEvent }
	/** One frame worth of events, folded in order; the transport queues them. */
	| { type: "apply_events"; events: PiEvent[] };

export const initialState: ConsoleState = {
	theme: "light",
	thinkingDisplay: "collapsed",
	// A phone opens with the rail collapsed: expanded it is a drawer over the transcript.
	sidebarCollapsed: typeof window !== "undefined" && window.innerWidth <= 1099,
	// Desktop starts with the file tree; narrow screens keep both overlay drawers closed.
	inspector: typeof window !== "undefined" && window.innerWidth > 1099 ? "files" : null,
	settingsOpen: false,
	connection: "connecting",
	workspaces: [],
	project: null,
	projects: [],
	session: null,
	models: [],
	thinkingLevels: [],
	commands: [],
	stats: null,
	turns: [],
	activeTurnId: null,
	pendingEchoTurnId: null,
	running: false,
	queued: { steering: [], followUp: [] },
	sessions: {},
	draft: "",
	extensions: [],
	notices: [],
	extensionStatus: {},
	extensionWidgets: {},
	extensionTitle: null,
	configChangedAt: null,
	// Until the bridge says otherwise, assume no password: the demo transport has none.
	auth: { required: false, authenticated: true },
	paintedOnce: false,
	authKnown: false,
	pending: false,
	process: "stopped",
	pagedBack: false,
	hasMore: false,
	oldestOffset: 0,
	turnOffset: 0,
	loadingOlder: false,
	configStale: false,
	localQueue: [],
	stopFeedback: null,
	opening: null,
	preflight: null,
	preflightOpen: false,
	preflightDismissed: false,
};
