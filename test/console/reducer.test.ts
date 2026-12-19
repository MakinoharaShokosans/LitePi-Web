/**
 * The reducer that turns pi's event stream into the transcript: a streaming turn, tool
 * cards that open and close, a turn that ends the way the run ended, and the per-session
 * flags the sidebar reads.
 *
 * These are the transitions a user cannot redo (a stalled tool card, a turn left
 * streaming, a flag that breathes forever), so they are pinned here rather than found by
 * watching the screen.
 */

import { describe, expect, it, vi } from "vitest";
import type { BootstrapPayload, PiEvent, PiMessage, SessionState, Turn } from "../../web/src/api/types.ts";
import { consoleReducer, type ConsoleState, initialState, type SessionFlag } from "../../web/src/state/console-store.tsx";
import { awaitingNextTurn } from "../../web/src/features/stream/turn/turnFacts.ts";

function bootstrap(overrides: Partial<BootstrapPayload> = {}): BootstrapPayload {
	return {
		project: { cwd: "/work", name: "work" },
		workspaces: [{ cwd: "/work", name: "work", busy: false, running: true, sessions: [{ path: "/sessions/s1.jsonl", busy: false, startedAt: 1 }] }],
		projects: [],
		process: "running",
		state: {
			sessionId: "s1",
			sessionFile: "/sessions/s1.jsonl",
			thinkingLevel: "off",
			isStreaming: false,
			isCompacting: false,
			autoCompactionEnabled: true,
			messageCount: 0,
			pendingMessageCount: 0,
		},
		models: [],
		thinkingLevels: ["off"],
		commands: [],
		stats: {
			sessionId: "s1",
			userMessages: 0,
			assistantMessages: 0,
			toolCalls: 0,
			toolResults: 0,
			totalMessages: 0,
			tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
			cost: 0,
		},
		messages: [],
		compactions: [],
		...overrides,
	};
}

function hydrated(messages: PiMessage[] = []): ConsoleState {
	return consoleReducer(initialState, { type: "hydrate", payload: bootstrap({ messages }) });
}

/** Applies a run of events, as the SSE feed would. */
function apply(state: ConsoleState, events: PiEvent[]): ConsoleState {
	return events.reduce((current, event) => consoleReducer(current, { type: "apply_event", event }), state);
}

const userTurn: PiEvent[] = [
	{ type: "agent_start" },
	{
		type: "message_start",
		message: { role: "user", content: "do the thing", timestamp: 1 },
	},
];

function lastTurn(state: ConsoleState): Turn {
	const turn = state.turns.at(-1);
	if (turn === undefined) throw new Error("expected a turn");
	return turn;
}

describe("a fresh console", () => {
	it("has not lost a link it never had", () => {
		// The initial value used to be `reconnecting`, which the telemetry bar draws as
		// "连接断开了，后台可能已退出" — over a tab whose first request was still on its way.
		expect(initialState.connection).toBe("connecting");
	});

	it("leaves the link to the callback that owns it", () => {
		// The reducer paints a payload, not a transport: which one answered is `set_connection`'s
		// business, because only the effects hold the transport that was actually chosen.
		expect(consoleReducer(initialState, { type: "hydrate", payload: bootstrap() }).connection).toBe("connecting");
	});
});

describe("hydrate", () => {
	it("paints the session the bridge reported", () => {
		const state = hydrated([
			{ role: "user", content: "hello", timestamp: 1 },
			{ role: "assistant", content: [{ type: "text", text: "hi" }], timestamp: 2 },
		]);
		expect(state.project?.cwd).toBe("/work");
		expect(state.session?.sessionId).toBe("s1");
		expect(state.turns).toHaveLength(1);
		expect(state.running).toBe(false);
	});

	it("keeps the draft when repainting the same workspace and drops it when switching", () => {
		const typed = consoleReducer(hydrated(), { type: "set_draft", draft: "half a thought" });
		expect(consoleReducer(typed, { type: "set_session", payload: bootstrap() }).draft).toBe("half a thought");
		expect(
			consoleReducer(typed, {
				type: "set_session",
				payload: bootstrap({ project: { cwd: "/other", name: "other" } }),
			}).draft,
		).toBe("");
	});

	it("keeps a background session's flag while another session is opened", () => {
		// The sidebar ignores the active session's flag, so hydrate does not need to prune.
		const flagged = consoleReducer(hydrated(), { type: "apply_event", event: { type: "agent_start" } });
		expect(flagged.sessions["/sessions/s1.jsonl"]).toMatchObject({ state: "running" });

		const switched = consoleReducer(flagged, {
			type: "set_session",
			payload: bootstrap({
				project: { cwd: "/other", name: "other" },
				state: { ...(bootstrap().state as SessionState), sessionFile: "/sessions/s2.jsonl", sessionId: "s2" },
				// The process list is what the paint is reconciled against: the session that is
				// still mid-turn has to be in it, or the paint would call it finished.
				workspaces: [
					{ cwd: "/work", name: "work", busy: true, running: true, sessions: [{ path: "/sessions/s1.jsonl", busy: true, startedAt: 1 }] },
				],
			}),
		});
		expect(switched.sessions["/sessions/s1.jsonl"]).toMatchObject({ state: "running" });
	});
});

describe("turn numbers", () => {
	const userMessage = (text: string, timestamp: number) => ({
		role: "user" as const,
		content: [{ type: "text" as const, text }],
		timestamp,
	});

	it("counts from the start of the conversation, not from the painted page", () => {
		// A page cut from the middle of a long session: its first turn is the 27th.
		const state = consoleReducer(initialState, {
			type: "hydrate",
			payload: bootstrap({
				messages: [userMessage("继续", 1), { role: "assistant", content: [], timestamp: 2 } as PiMessage],
				turnOffset: 26,
				// The page on screen starts at message 30, so a page in front of it can arrive.
				oldestOffset: 30,
				hasMore: true,
			}),
		});
		expect(state.turns.map((turn) => turn.index)).toEqual([27]);
	});

	it("keeps the numbers when an older page is prepended", () => {
		let state = consoleReducer(initialState, {
			type: "hydrate",
			payload: bootstrap({
				messages: [userMessage("继续", 1), { role: "assistant", content: [], timestamp: 2 } as PiMessage],
				turnOffset: 26,
				// The page on screen starts at message 30, so a page in front of it can arrive.
				oldestOffset: 30,
				hasMore: true,
			}),
		});
		state = consoleReducer(state, {
			type: "prepend_older",
			messages: [userMessage("第一问", 0), { role: "assistant", content: [], timestamp: 0 } as PiMessage],
			compactions: [],
			hasMore: false,
			oldestOffset: 20,
			turnOffset: 25,
		});
		expect(state.turns.map((turn) => turn.index)).toEqual([26, 27]);
	});

	it("keeps the fold marker out of a cut turn, so no number appears twice", () => {
		// A page cut through the middle of a turn starts with the continuation: a turn with no
		// question of its own. A fold older than every turn on the page sits above it as a
		// marker. The join used to take `turns[0]`, which could be that marker — the question
		// landed on the fold and the continuation row kept the same number beside it.
		let state = consoleReducer(initialState, {
			type: "hydrate",
			payload: bootstrap({
				messages: [{ role: "assistant", content: [{ type: "text", text: "上半段" }], timestamp: 2_000 } as PiMessage],
				compactions: [{ at: 500, offset: 30, summary: "早先的对话" }],
				turnOffset: 26,
				oldestOffset: 30,
				hasMore: true,
			}),
		});
		expect(state.turns.map((turn) => turn.id)).toEqual(["turn_compaction", "turn_26"]);
		expect(state.turns[1]).toMatchObject({ index: 26, userPrompt: "" });

		state = consoleReducer(state, {
			type: "prepend_older",
			messages: [userMessage("第一问", 1_000)],
			compactions: [],
			hasMore: false,
			oldestOffset: 0,
			turnOffset: 25,
		});

		// The fold stays where it was, above the turn it belongs to, and the cut turn carries
		// the question the older page brought — once.
		expect(state.turns.map((turn) => turn.id)).toEqual(["turn_compaction", "turn_26"]);
		expect(state.turns[1]).toMatchObject({ index: 26, userPrompt: "第一问" });
		expect(state.turns.filter((turn) => turn.userPrompt === "第一问")).toHaveLength(1);
	});

	it("remembers that the reader went back, so the top can say it is the top", () => {
		// The line "没有更早的回合了" belongs to a conversation that was paged, not to a short one:
		// a session of three turns never asked, and gets no answer line above it.
		const paged = consoleReducer(initialState, {
			type: "hydrate",
			payload: bootstrap({ messages: [userMessage("继续", 1)], turnOffset: 26, oldestOffset: 30, hasMore: true }),
		});
		expect(paged.pagedBack).toBe(false);

		const older = consoleReducer(paged, {
			type: "prepend_older",
			messages: [userMessage("第一问", 0)],
			compactions: [],
			hasMore: false,
			oldestOffset: 0,
			turnOffset: 25,
		});
		expect(older.pagedBack).toBe(true);

		// A repaint is a different conversation: the flag does not survive it.
		const repainted = consoleReducer(older, { type: "hydrate", payload: bootstrap() });
		expect(repainted.pagedBack).toBe(false);
	});
});

describe("a streaming turn", () => {
	it("opens a turn on the user message and streams text into it", () => {
		const state = apply(hydrated(), [
			...userTurn,
			{ type: "message_start", message: { role: "assistant", content: [], timestamp: 2 } },
			{
				type: "message_update",
				usage: {
					input: 1,
					output: 1,
					cacheRead: 0,
					cacheWrite: 0,
					totalTokens: 2,
					cost: { total: 0 },
				},
				assistantMessageEvent: { type: "text_start", contentIndex: 0 },
			},
			{
				type: "message_update",
				usage: {
					input: 1,
					output: 1,
					cacheRead: 0,
					cacheWrite: 0,
					totalTokens: 2,
					cost: { total: 0 },
				},
				assistantMessageEvent: { type: "text_delta", contentIndex: 0, delta: "hello" },
			},
		]);
		expect(state.running).toBe(true);
		expect(lastTurn(state)).toMatchObject({ userPrompt: "do the thing", status: "streaming" });
		expect(lastTurn(state).entries[0]).toMatchObject({ kind: "markdown", text: "hello" });
	});

	it("appends deltas to one markdown entry instead of one entry per token", () => {
		const base = apply(hydrated(), userTurn);
		const withAssistant = apply(base, [
			{ type: "message_start", message: { role: "assistant", content: [], timestamp: 2 } },
		]);
		const delta = (text: string): PiEvent => ({
			type: "message_update",
			usage: {
				input: 0,
				output: 0,
				cacheRead: 0,
				cacheWrite: 0,
				totalTokens: 0,
				cost: { total: 0 },
			},
			assistantMessageEvent: { type: "text_delta", contentIndex: 0, delta: text },
		});
		const state = apply(withAssistant, [delta("one "), delta("two")]);
		expect(lastTurn(state).entries).toHaveLength(1);
		expect(lastTurn(state).entries[0]).toMatchObject({ kind: "markdown", text: "one two" });
	});

	it("closes a thinking block once answer text starts", () => {
		const state = apply(hydrated(), [
			...userTurn,
			{ type: "message_start", message: { role: "assistant", content: [], timestamp: 2 } },
			{
				type: "message_update",
				usage: {
					input: 0,
					output: 0,
					cacheRead: 0,
					cacheWrite: 0,
					totalTokens: 0,
					cost: { total: 0 },
				},
				assistantMessageEvent: { type: "thinking_delta", contentIndex: 0, delta: "considering" },
			},
			{
				type: "message_update",
				usage: {
					input: 0,
					output: 0,
					cacheRead: 0,
					cacheWrite: 0,
					totalTokens: 0,
					cost: { total: 0 },
				},
				assistantMessageEvent: { type: "text_delta", contentIndex: 1, delta: "answer" },
			},
		]);
		expect(lastTurn(state).entries[0]).toMatchObject({ kind: "thinking", text: "considering", streaming: false });
	});

	it("shows a tool call from its first partial argument byte", () => {
		const state = apply(hydrated(), [
			...userTurn,
			{ type: "message_start", message: { role: "assistant", content: [], timestamp: 2 } },
			{
				type: "message_update",
				usage: {
					input: 0,
					output: 0,
					cacheRead: 0,
					cacheWrite: 0,
					totalTokens: 0,
					cost: { total: 0 },
				},
				assistantMessageEvent: { type: "toolcall_start", contentIndex: 0, id: "t1", toolName: "read" },
			},
			{
				type: "message_update",
				usage: {
					input: 0,
					output: 0,
					cacheRead: 0,
					cacheWrite: 0,
					totalTokens: 0,
					cost: { total: 0 },
				},
				assistantMessageEvent: { type: "toolcall_delta", contentIndex: 0, delta: '{"path"' },
			},
		]);
		const entry = lastTurn(state).entries[0];
		expect(entry?.kind === "tool" && entry.tool).toMatchObject({
			id: "t1",
			name: "read",
			status: "preparing",
			argumentBytes: 7,
		});
	});

	it("keeps a card preparing while its arguments keep arriving", () => {
		// Cancelling it on the next delta would label every long argument stream cancelled.
		const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { total: 0 } };
		const state = apply(hydrated(), [
			...userTurn,
			{ type: "message_start", message: { role: "assistant", content: [], timestamp: 2 } },
			{
				type: "message_update",
				usage,
				assistantMessageEvent: { type: "toolcall_start", contentIndex: 0, id: "t1", toolName: "write" },
			},
			{
				type: "message_update",
				usage,
				assistantMessageEvent: { type: "toolcall_delta", contentIndex: 0, delta: '{"path":"a' },
			},
			{
				type: "message_update",
				usage,
				assistantMessageEvent: { type: "toolcall_delta", contentIndex: 0, delta: '.ts","content":"hi"}' },
			},
		]);
		const entry = lastTurn(state).entries[0];
		expect(entry?.kind === "tool" && entry.tool.status).toBe("preparing");
		expect(entry?.kind === "tool" && entry.tool.argumentBytes).toBe(30);

		// Settling without a result is the case that must not be left spinning.
		const settled = apply(state, [{ type: "agent_settled", aborted: true }]);
		const closed = lastTurn(settled).entries[0];
		expect(closed?.kind === "tool" && closed.tool.status).toBe("cancelled");
	});

	it("moves a tool through running to its result", () => {
		const state = apply(hydrated(), [
			...userTurn,
			{ type: "message_start", message: { role: "assistant", content: [], timestamp: 2 } },
			{ type: "tool_execution_start", toolCallId: "t1", toolName: "read", args: { path: "a.ts" } },
			{ type: "tool_execution_update", toolCallId: "t1", toolName: "read", partialResult: { content: [] } },
			{
				type: "tool_execution_end",
				toolCallId: "t1",
				toolName: "read",
				result: { content: [{ type: "text", text: "body" }] },
				isError: false,
				durationMs: 12,
			},
		]);
		const entry = lastTurn(state).entries[0];
		expect(entry?.kind === "tool" && entry.tool).toMatchObject({
			status: "ok",
			output: "body",
			durationMs: 12,
		});
	});
});

describe("how a turn ends", () => {
	it("closes the turn when pi settles", () => {
		const state = apply(hydrated(), [...userTurn, { type: "agent_settled", aborted: false }]);
		expect(state.running).toBe(false);
		expect(lastTurn(state)).toMatchObject({ status: "done" });
		expect(state.sessions["/sessions/s1.jsonl"]).toMatchObject({ state: "done" });
	});

	it("marks a turn that 中止 stopped, and closes the tool it cut off", () => {
		// pi sends no result for a tool that was aborted, so this card would spin forever.
		const state = apply(hydrated(), [
			...userTurn,
			{ type: "message_start", message: { role: "assistant", content: [], timestamp: 2 } },
			{ type: "tool_execution_start", toolCallId: "t1", toolName: "bash", args: { command: "sleep 60" } },
			{ type: "agent_settled", aborted: true },
		]);
		const entry = lastTurn(state).entries[0];
		expect(entry?.kind === "tool" && entry.tool.status).toBe("cancelled");
		expect(lastTurn(state)).toMatchObject({ status: "done", aborted: true });
		expect(state.queued).toEqual({ steering: [], followUp: [] });
	});

	it("leaves finished turns as they were when a later run aborts", () => {
		const state = apply(hydrated(), [
			...userTurn,
			{ type: "agent_settled", aborted: false },
			...userTurn,
			{ type: "agent_settled", aborted: true },
		]);
		expect(state.turns.map((turn) => turn.aborted)).toEqual([undefined, true]);
	});

	it("gives a failed turn an error card and an error flag", () => {
		const state = apply(hydrated(), [
			...userTurn,
			{
				type: "message_start",
				message: { role: "assistant", content: [], timestamp: 2 },
			},
			{
				type: "message_end",
				message: {
					role: "assistant",
					content: [],
					timestamp: 3,
					stopReason: "error",
					errorMessage: "HTTP 401 Unauthorized",
				},
			},
			{ type: "agent_settled", aborted: false },
		]);
		expect(lastTurn(state).status).toBe("error");
		expect(lastTurn(state).entries[0]).toMatchObject({
			kind: "error",
			error: { title: "密钥无效或已过期 (401)" },
		});
		expect(state.sessions["/sessions/s1.jsonl"]).toMatchObject({ state: "error" });
	});

	it("reports a retry and then the outcome", () => {
		const state = apply(hydrated(), [
			...userTurn,
			{ type: "auto_retry_start", attempt: 1, maxAttempts: 3, delayMs: 100, errorMessage: "HTTP 503" },
		]);
		expect(lastTurn(state).entries[0]).toMatchObject({ kind: "notice", level: "warn" });
		const notice = lastTurn(state).entries[0];
		expect(notice?.kind === "notice" && notice.text).toContain("1/3");

		const failed = apply(state, [{ type: "auto_retry_end", success: false, attempt: 3, finalError: "HTTP 503" }]);
		expect(lastTurn(failed).entries[0]).toMatchObject({ kind: "error" });
	});
});

describe("compaction", () => {
	it("leaves a seam with the token counts and the summary", () => {
		const state = apply(hydrated(), [
			...userTurn,
			{ type: "compaction_start", reason: "threshold" },
			{
				type: "compaction_end",
				reason: "threshold",
				result: { tokensBefore: 900, estimatedTokensAfter: 200, summary: "earlier turns" },
				aborted: false,
				willRetry: false,
			},
		]);
		expect(lastTurn(state).entries.at(-1)).toMatchObject({
			kind: "compaction",
			tokensBefore: 900,
			tokensAfter: 200,
			summary: "earlier turns",
		});
		expect(state.session?.isCompacting).toBe(false);
	});

	it("shows a compaction failure as an error", () => {
		const state = apply(hydrated(), [
			...userTurn,
			{
				type: "compaction_end",
				reason: "manual",
				aborted: false,
				willRetry: false,
				errorMessage: "compaction failed",
			},
		]);
		expect(lastTurn(state).entries[0]).toMatchObject({ kind: "error", error: { kind: "compaction" } });
	});
});

describe("session state the events carry", () => {
	it("tracks the queue pi reports", () => {
		const state = apply(hydrated(), [{ type: "queue_update", steering: ["now"], followUp: ["later", "after"] }]);
		expect(state.queued).toEqual({ steering: ["now"], followUp: ["later", "after"] });
	});

	it("tracks a rename and a thinking-level change", () => {
		const state = apply(hydrated(), [
			{ type: "session_info_changed", name: "renamed" },
			{ type: "thinking_level_changed", level: "high" },
		]);
		expect(state.session).toMatchObject({ sessionName: "renamed", thinkingLevel: "high" });
	});

	it("queues an extension prompt and drops it on dismiss", () => {
		const asked = apply(hydrated(), [
			{ type: "extension_ui_request", id: "e1", method: "confirm", title: "Run this?", message: "rm -rf" },
		]);
		expect(asked.extensions).toHaveLength(1);
		expect(consoleReducer(asked, { type: "dismiss_extension", id: "e1" }).extensions).toEqual([]);
	});

	it("keeps the session a background dialog came from", () => {
		// pi sends the request once; a dialog from a session nobody is painting has to
		// remember where the answer goes, or that turn waits forever.
		const state = apply(hydrated(), [
			{
				type: "extension_ui_request",
				id: "e3",
				method: "confirm",
				title: "Run this?",
				message: "rm -rf",
				session: "/sessions/s2.jsonl",
			},
		]);
		expect(state.extensions[0]?.session).toBe("/sessions/s2.jsonl");
	});

	it("ignores an extension method the console cannot render", () => {
		const state = apply(hydrated(), [
			{ type: "extension_ui_request", id: "e2", method: "hologram", title: "?" } as unknown as PiEvent,
		]);
		expect(state.extensions).toEqual([]);
	});
});

describe("what a settled run says about the session", () => {
	it("reads the run that just settled, not an error left on an older turn", () => {
		// `closeAllTurns` keeps `status: "error"` on the turn that failed, so a `some` over the
		// transcript kept the sidebar dot red long after a retry had succeeded.
		const failed: Turn = {
			id: "turn_error",
			index: 1,
			userPrompt: "第一问",
			entries: [],
			status: "error",
			elapsedMs: 0,
			startedAt: 1,
		};
		const painted = { ...hydrated(), turns: [failed] };
		const state = apply(painted, [...userTurn, { type: "agent_settled", aborted: false }]);

		expect(state.turns.map((turn) => turn.status)).toEqual(["error", "done"]);
		expect(state.sessions["/sessions/s1.jsonl"] ?? { state: "done" }).toMatchObject({ state: "done" });
	});

	it("drops a stop notice when the console paints another conversation", () => {
		// The bar describes the run that was on screen. Carried across a paint it reads over a
		// conversation it has nothing to do with — and it has no dismiss control.
		const stopped = consoleReducer(hydrated(), { type: "set_stop_feedback", text: "已停止这一轮" });
		expect(stopped.stopFeedback).toBe("已停止这一轮");

		expect(consoleReducer(stopped, { type: "hydrate", payload: bootstrap() }).stopFeedback).toBeNull();
	});
});

describe("background session flags", () => {
	it("turns a flag from running to done when its session stops being busy", () => {
		// The frames may never reach this tab; the workspace list is what it sees.
		const state = apply(hydrated(), [{ type: "agent_start" }]);
		expect(state.sessions["/sessions/s1.jsonl"]).toMatchObject({ state: "running" });

		const settled = consoleReducer(state, {
			type: "set_workspaces",
			workspaces: [{ cwd: "/work", name: "work", busy: false, running: true, sessions: [{ path: "/sessions/s1.jsonl", busy: false, startedAt: 1 }] }],
		});
		expect(settled.sessions["/sessions/s1.jsonl"]).toMatchObject({ state: "done" });
	});

	it("leaves a flag running while its workspace is still busy", () => {
		const state = apply(hydrated(), [{ type: "agent_start" }]);
		const still = consoleReducer(state, {
			type: "set_workspaces",
			workspaces: [{ cwd: "/work", name: "work", busy: true, running: true, sessions: [{ path: "/sessions/s1.jsonl", busy: true, startedAt: 1 }] }],
		});
		expect(still.sessions["/sessions/s1.jsonl"]).toMatchObject({ state: "running" });
	});

	it("shows a dot for a session another tab started, from the process list alone", () => {
		// No frames for that session ever reach this tab; the workspace list carries it.
		const state = consoleReducer(hydrated(), {
			type: "set_workspaces",
			workspaces: [
				{
					cwd: "/work",
					name: "work",
					busy: true,
					running: true,
					sessions: [
						{ path: "/sessions/s1.jsonl", busy: false, startedAt: 1 },
						{ path: "/sessions/s2.jsonl", busy: true, startedAt: 1 },
					],
				},
			],
		});

		expect(state.sessions["/sessions/s2.jsonl"]).toMatchObject({ state: "running", cwd: "/work" });
		expect(state.sessions["/sessions/s1.jsonl"]).toBeUndefined();
	});

	it("records a background session's run state without touching the painted one", () => {
		const started = consoleReducer(hydrated(), {
			type: "flag_session",
			path: "/sessions/s2.jsonl",
			cwd: "/work",
			state: "running",
		});
		const settled = consoleReducer(started, {
			type: "flag_session",
			path: "/sessions/s2.jsonl",
			cwd: "/work",
			state: "done",
		});

		expect(settled.sessions["/sessions/s2.jsonl"]).toMatchObject({ state: "done" });
		expect(settled.session?.sessionFile).toBe("/sessions/s1.jsonl");
		expect(settled.running).toBe(false);
	});

	it("keeps a done flag until the session is opened", () => {
		const state = consoleReducer(apply(hydrated(), [{ type: "agent_start" }, { type: "agent_settled", aborted: false }]), {
			type: "set_workspaces",
			workspaces: [{ cwd: "/work", name: "work", busy: false, running: true, sessions: [{ path: "/sessions/s1.jsonl", busy: false, startedAt: 1 }] }],
		});
		expect(state.sessions["/sessions/s1.jsonl"]).toBeDefined();
		const opened = consoleReducer(state, { type: "mark_session_seen", path: "/sessions/s1.jsonl" });
		expect(Object.keys(opened.sessions as Record<string, SessionFlag>)).toEqual([]);
	});

	it("seeds a running flag from the workspace list when the tab never saw the start", () => {
		// A reload, a second tab or a turn pi ran from the terminal: no `agent_start` ever
		// reached this tab, so the row of that session would go blank the moment you look
		// away from it. The process list is the second account of who is busy.
		const state = consoleReducer(initialState, {
			type: "hydrate",
			payload: bootstrap({
				state: { ...bootstrap().state!, sessionId: "s2", sessionFile: "/sessions/s2.jsonl" },
				workspaces: [
					{
						cwd: "/work",
						name: "work",
						busy: true,
						running: true,
						sessions: [
							{ path: "/sessions/s1.jsonl", busy: true, startedAt: 1 },
							{ path: "/sessions/s2.jsonl", busy: false, startedAt: 2 },
						],
					},
				],
			}),
		});

		expect(state.sessions["/sessions/s1.jsonl"]).toMatchObject({ state: "running", cwd: "/work" });
		// The session on screen still shows its own state, not a flag of its own.
		expect(state.sessions["/sessions/s2.jsonl"]).toBeUndefined();
	});

	it("keeps that flag when the console opens another session", () => {
		const seeded = consoleReducer(initialState, {
			type: "hydrate",
			payload: bootstrap({
				state: { ...bootstrap().state!, sessionId: "s2", sessionFile: "/sessions/s2.jsonl" },
				workspaces: [
					{ cwd: "/work", name: "work", busy: true, running: true, sessions: [{ path: "/sessions/s1.jsonl", busy: true, startedAt: 1 }] },
				],
			}),
		});
		const switched = consoleReducer(seeded, {
			type: "set_session",
			payload: bootstrap({
				state: { ...bootstrap().state!, sessionId: "s3", sessionFile: "/sessions/s3.jsonl" },
				workspaces: [
					{
						cwd: "/work",
						name: "work",
						busy: true,
						running: true,
						sessions: [
							{ path: "/sessions/s1.jsonl", busy: true, startedAt: 1 },
							{ path: "/sessions/s3.jsonl", busy: false, startedAt: 3 },
						],
					},
				],
			}),
		});

		expect(switched.sessions["/sessions/s1.jsonl"]).toMatchObject({ state: "running" });
	});
});

describe("a batched frame", () => {
	const frame: PiEvent[] = [
		{ type: "agent_start" },
		{ type: "message_start", message: { role: "user", content: "do the thing", timestamp: 1 } },
		{ type: "message_start", message: { role: "assistant", content: [], timestamp: 2 } },
		{
			type: "message_update",
			usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2, cost: { total: 0 } },
			assistantMessageEvent: { type: "text_delta", contentIndex: 0, delta: "half a " },
		},
		{
			type: "message_update",
			usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 3, cost: { total: 0 } },
			assistantMessageEvent: { type: "text_delta", contentIndex: 0, delta: "sentence" },
		},
	];

	it("folds a frame exactly as applying its events one by one does", () => {
		// One starting state, cloned, and one clock: `withSessionFlag` stamps `at: Date.now()` on
		// both paths, so a millisecond boundary between them made this whole-state comparison flaky.
		vi.useFakeTimers({ now: 1_700_000_000_000 });
		try {
			const start = hydrated();
			const batched = consoleReducer(structuredClone(start), { type: "apply_events", events: frame });
			const oneByOne = apply(structuredClone(start), frame);
			expect(batched).toEqual(oneByOne);
			expect(batched.turns).toHaveLength(1);
			expect(batched.turns[0]?.entries).toMatchObject([{ kind: "markdown", text: "half a sentence" }]);
		} finally {
			vi.useRealTimers();
		}
	});

	it("returns the same state for an empty frame, so a quiet frame cannot repaint", () => {
		const state = hydrated();
		expect(consoleReducer(state, { type: "apply_events", events: [] })).toBe(state);
	});

	it("leaves the sidebar's slices untouched while a turn streams", () => {
		// The sidebar tree is memoized on these references: one that changed per delta would
		// repaint every project row on every token.
		const before = apply(hydrated(), frame.slice(0, 4));
		const after = apply(before, [frame[4] as PiEvent]);
		expect(after.projects).toBe(before.projects);
		expect(after.sessions).toBe(before.sessions);
		expect(after.project).toBe(before.project);
		expect(after.workspaces).toBe(before.workspaces);
		expect(after.stats).toBe(before.stats);
	});
});

describe("a compaction between turns", () => {
	const oneTurn: PiEvent[] = [
		{ type: "agent_start" },
		{ type: "message_start", message: { role: "user", content: "写一个脚本", timestamp: 1 } },
		{ type: "message_start", message: { role: "assistant", content: [], timestamp: 2 } },
		{
			type: "message_update",
			usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2, cost: { total: 0 } },
			assistantMessageEvent: { type: "text_delta", contentIndex: 0, delta: "好" },
		},
		{ type: "agent_settled", aborted: false },
	];

	it("lands on the last turn when nothing is streaming, so /compact is visible", () => {
		const finished = apply(hydrated(), oneTurn);
		const compacting = apply(finished, [{ type: "compaction_start", reason: "manual" }]);
		expect(compacting.session?.isCompacting).toBe(true);
		// The seam is drawn where the work stopped and spins: it is the fold, not a notice about it.
		expect(compacting.turns.at(-1)?.entries.at(-1)).toMatchObject({
			kind: "compaction",
			state: "running",
		});

		const done = apply(compacting, [
			{
				type: "compaction_end",
				reason: "manual",
				result: { tokensBefore: 1200, tokensAfter: 300, summary: "早先的对话" },
				aborted: false,
				willRetry: false,
			},
		]);
		expect(done.session?.isCompacting).toBe(false);
		// The "in progress" line is replaced, not stacked above the seam.
		expect(done.turns.at(-1)?.entries).toMatchObject([
			{ kind: "markdown", text: "好" },
			{ kind: "compaction", state: "done", summary: "早先的对话", tokensBefore: 1200, tokensAfter: 300 },
		]);
		expect(done.turns).toHaveLength(1);
	});

	it("gets a row of its own in a session that has no turns yet", () => {
		const state = apply(hydrated(), [
			{ type: "compaction_start", reason: "threshold" },
			{
				type: "compaction_end",
				reason: "threshold",
				result: { tokensBefore: 900, summary: "摘要" },
				aborted: false,
				willRetry: false,
			},
		]);
		expect(state.turns).toHaveLength(1);
		expect(state.turns[0]?.entries).toMatchObject([
			{ kind: "compaction", state: "done", summary: "摘要", tokensBefore: 900 },
		]);
	});
});

describe("a slash command", () => {
	const command = "/skill:review 看看这个 PR";

	it("is painted when it is sent, and pi's echo does not open a second turn", () => {
		const sent = consoleReducer(hydrated(), { type: "begin_command_turn", prompt: command });
		expect(sent.turns).toHaveLength(1);
		expect(sent.turns[0]?.userPrompt).toBe(command);

		// pi expands the template, so the echoed user message is the expanded body.
		const echoed = apply(sent, [
			{ type: "agent_start" },
			{ type: "message_start", message: { role: "user", content: "## 审查要求\n…", timestamp: 5 } },
		]);
		expect(echoed.turns).toHaveLength(1);
		expect(echoed.turns[0]?.userPrompt).toBe(command);
		expect(echoed.pendingEchoTurnId).toBeNull();
	});

	it("leaves no row behind when the bridge refuses the command", () => {
		const sent = consoleReducer(hydrated(), { type: "begin_command_turn", prompt: command });
		const refused = consoleReducer(sent, { type: "command_failed" });
		expect(refused.turns).toHaveLength(0);
		expect(refused.running).toBe(false);
		expect(refused.activeTurnId).toBeNull();
	});

	it("takes the plain prompt path when the text is not a command", () => {
		const state = apply(hydrated(), [
			{ type: "agent_start" },
			{ type: "message_start", message: { role: "user", content: "普通提问", timestamp: 6 } },
		]);
		expect(state.turns.map((turn) => turn.userPrompt)).toEqual(["普通提问"]);
	});
});

describe("opening a session whose process is still booting", () => {
	it("marks the opening, so the strip can name what is still running behind the paint", () => {
		const opening = consoleReducer(hydrated(), { type: "begin_open", path: "/work/.pi/sessions/a.jsonl" });
		expect(opening.opening).toBe("/work/.pi/sessions/a.jsonl");
	});

	it("keeps the mark across the file paint, so the transcript does not blink without it", () => {
		// The file paint lands first and is authoritative for what exists on disk; it must not
		// read as "the process answered", or the strip would disappear a second too early.
		const opening = consoleReducer(hydrated(), { type: "begin_open", path: "/work/.pi/sessions/a.jsonl" });
		const painted = consoleReducer(opening, { type: "set_session", payload: bootstrap({ messages: [] }) });
		expect(painted.opening).toBe("/work/.pi/sessions/a.jsonl");
		expect(painted.session).not.toBeNull();
	});

	it("clears when the start answers, and a second end does not churn the state", () => {
		const opening = consoleReducer(hydrated(), { type: "begin_open", path: "/work/.pi/sessions/a.jsonl" });
		const done = consoleReducer(opening, { type: "end_open" });
		expect(done.opening).toBeNull();
		expect(consoleReducer(done, { type: "end_open" })).toBe(done);
	});
});

describe("a workspace with no session", () => {
	it("paints the empty state instead of inventing a session", () => {
		// #22: deleting the last session leaves a workspace with nothing to paint, and the
		// console has to show that, not a process it made up.
		const state = consoleReducer(initialState, {
			type: "hydrate",
			payload: bootstrap({ state: null, process: "stopped", messages: [], compactions: [] }),
		});

		expect(state.session).toBeNull();
		expect(state.turns).toEqual([]);
		expect(state.stats).toBeNull();
		expect(state.process).toBe("stopped");
		expect(state.running).toBe(false);
		expect(state.pending).toBe(false);
		expect(state.hasMore).toBe(false);
		expect(state.project?.cwd).toBe("/work");
	});
});

describe("a send that never landed", () => {
	it("is pending until pi starts a turn, never running on the button alone", () => {
		const sent = consoleReducer(hydrated(), { type: "set_pending", pending: true });
		expect(sent.pending).toBe(true);
		expect(sent.running).toBe(false);

		const started = apply(sent, [{ type: "agent_start" }]);
		expect(started.pending).toBe(false);
		expect(started.running).toBe(true);
	});

	it("goes back to idle with the text restored and a card of its own", () => {
		const failed = consoleReducer(consoleReducer(hydrated(), { type: "set_pending", pending: true }), {
			type: "send_failed",
			text: "写一个脚本",
			reason: "HTTP 502 on /api/prompt",
		});

		expect(failed.pending).toBe(false);
		expect(failed.running).toBe(false);
		expect(failed.draft).toBe("写一个脚本");
		const turn = lastTurn(failed);
		expect(turn).toMatchObject({ userPrompt: "写一个脚本", status: "error" });
		expect(turn.entries).toMatchObject([
			{ kind: "error", error: { title: "消息未送达", kind: "request", retryable: true } },
		]);
	});

	it("lands on the turn the failed command opened, not on a finished one", () => {
		const finished = apply(hydrated(), [
			{ type: "agent_start" },
			{ type: "message_start", message: { role: "user", content: "first", timestamp: 1 } },
			{ type: "agent_settled", aborted: false },
		]);
		const sent = consoleReducer(finished, { type: "begin_command_turn", prompt: "/skill:review" });
		const failed = consoleReducer(sent, { type: "send_failed", text: "/skill:review", reason: "HTTP 500" });

		expect(failed.turns).toHaveLength(2);
		expect(failed.turns[0]).toMatchObject({ userPrompt: "first", status: "done" });
		expect(failed.turns[1]).toMatchObject({ userPrompt: "/skill:review", status: "error" });
		// The last entry of the old turn is not where the failure belongs.
		expect(failed.turns[0]?.entries.some((entry) => entry.kind === "error")).toBe(false);
	});

	it("closes a settling turn as idle as well, so nothing stays pending forever", () => {
		const settled = apply(consoleReducer(hydrated(), { type: "set_pending", pending: true }), [
			{ type: "agent_settled", aborted: false },
		]);
		expect(settled.pending).toBe(false);
		expect(settled.running).toBe(false);
	});
});

describe("a compaction that was stopped", () => {
	it("says so instead of drawing a seam for context that is still there", () => {
		const state = apply(hydrated(), [
			{ type: "compaction_start", reason: "manual" },
			{ type: "compaction_end", reason: "manual", aborted: true, willRetry: false },
		]);
		expect(state.session?.isCompacting).toBe(false);
		const entries = state.turns.at(-1)?.entries ?? [];
		// The row stays where the fold was, and says it folded nothing: a stopped compaction that
		// drew a finished seam would claim context had been replaced when it is all still there.
		expect(entries).toMatchObject([{ kind: "compaction", state: "done", aborted: true }]);
		expect(entries.some((entry) => entry.kind === "compaction" && entry.aborted !== true)).toBe(false);
	});
});

describe("the right drawer", () => {
	it("shows one panel at a time, and `null` closes it", () => {
		const session = consoleReducer(initialState, { type: "set_inspector", panel: "session" });
		expect(session.inspector).toBe("session");

		// The second top-bar button switches the content instead of stacking a second drawer.
		const files = consoleReducer(session, { type: "set_inspector", panel: "files" });
		expect(files.inspector).toBe("files");

		expect(consoleReducer(files, { type: "set_inspector", panel: null }).inspector).toBeNull();
	});
});

describe("the settings dialog's dialogs", () => {
	it("opens on either key or button and closes the same way", () => {
		const open = consoleReducer(initialState, { type: "set_settings_open", open: true });
		expect(open.settingsOpen).toBe(true);
		expect(consoleReducer(open, { type: "set_settings_open", open: false }).settingsOpen).toBe(false);
	});

	it("leaves the drawer alone: the two overlays are separate", () => {
		const both = consoleReducer(consoleReducer(initialState, { type: "set_inspector", panel: "files" }), {
			type: "set_settings_open",
			open: true,
		});
		expect(both.inspector).toBe("files");
		expect(both.settingsOpen).toBe(true);
	});
});

describe("the runtime switches", () => {
	it("takes the new value on the spot, because that is what the command did", () => {
		const state = [
			{ type: "set_auto_compaction", enabled: false } as const,
			{ type: "set_auto_retry", enabled: false } as const,
			{ type: "set_queue_mode", steering: "all" } as const,
		].reduce(consoleReducer, hydrated());
		expect(state.session?.autoCompactionEnabled).toBe(false);
		expect(state.session?.autoRetryEnabled).toBe(false);
		expect(state.session?.steeringMode).toBe("all");
		// Only the field that was named moves: one mode at a time arrives in its own event.
		expect(state.session?.followUpMode).toBeUndefined();
	});

	it("keeps sessions without a state from growing one", () => {
		const empty = consoleReducer(initialState, { type: "set_auto_compaction", enabled: false });
		expect(empty.session).toBeNull();
	});
});

describe("a live turn repainted from the bridge", () => {
	/**
	 * Switching to another session and back reloads the painted one from the bridge, which
	 * reports the file on disk plus `isStreaming`. The file holds no half-written answer, so
	 * the last turn replays as *done* unless the repaint re-attaches it — and the running
	 * answer then has nowhere to land: the console drew "正在准备这一轮…" over a turn that was
	 * in fact still being written, and every delta was dropped by `withActiveTurn`.
	 */
	const liveMessages: PiMessage[] = [
		{ role: "user", content: "do the thing", timestamp: 1 },
		{ role: "assistant", content: [{ type: "text", text: "the first half" }], timestamp: 2 },
	];

	function repainted(): ConsoleState {
		return consoleReducer(initialState, {
			type: "set_session",
			payload: bootstrap({
				state: { ...bootstrap().state!, isStreaming: true, messageCount: 2 },
				messages: liveMessages,
			}),
		});
	}

	it("keeps the last turn streaming instead of closing it", () => {
		expect(lastTurn(repainted()).status).toBe("streaming");
	});

	it("points the active turn at the last one, so the rest of the answer lands", () => {
		const state = repainted();
		expect(state.activeTurnId).toBe(lastTurn(state).id);
	});

	it("shows no 'preparing the next turn' row over a turn that is still running", () => {
		const state = repainted();
		expect(awaitingNextTurn({ pending: state.pending, running: state.running, activeTurnId: state.activeTurnId })).toBe(false);
	});

	it("appends the deltas that arrive after the repaint", () => {
		const state = repainted();
		const after = apply(state, [
			{
				type: "message_update",
				usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { total: 0 } },
				assistantMessageEvent: { type: "text_delta", contentIndex: 0, delta: " and the rest" },
			},
		]);
		const markdown = after.turns
			.at(-1)!
			.entries.filter((entry) => entry.kind === "markdown")
			.map((entry) => (entry.kind === "markdown" ? entry.text : ""));
		// One block, continued: two blocks would draw the answer split in half.
		expect(markdown).toEqual(["the first half and the rest"]);
	});

	it("still closes every turn when the bridge says the session is idle", () => {
		const state = consoleReducer(initialState, { type: "set_session", payload: bootstrap({ messages: liveMessages }) });
		expect(state.turns.every((turn) => turn.status === "done")).toBe(true);
		expect(state.activeTurnId).toBeNull();
	});
});
