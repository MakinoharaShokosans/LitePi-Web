/** The runtime switches of one live session: model, thinking, compaction, retry and queues. */
import type { ModelChoice, QueueMode, SessionState, SessionStats } from "../../../shared/types.ts";
import { HttpError } from "../../http/http-error.ts";
import { resolveWorkspacePath } from "../../runtime/session-pool.ts";
import type { BridgeContext, BridgeRequest } from "../context.ts";
import { type RawSessionState, toModelChoice, toSessionState } from "./state.ts";

export async function abort(context: BridgeContext, request: BridgeRequest): Promise<{ ok: true }> {
	const entry = await context.pool.open(request.cwd, request.session);
	await entry.pi.send({ type: "abort" });
	return { ok: true };
}

/** Drops every queued steer and follow-up message for one workspace. */
export async function clearQueue(context: BridgeContext, request: BridgeRequest): Promise<{ ok: true }> {
	const entry = await context.pool.open(request.cwd, request.session);
	await entry.pi.send({ type: "clear_queue" });
	return { ok: true };
}

export async function setModel(context: BridgeContext, request: BridgeRequest): Promise<ModelChoice> {
	const provider = typeof request.body.provider === "string" ? request.body.provider : "";
	const id = typeof request.body.id === "string" ? request.body.id : "";
	if (provider.length === 0 || id.length === 0) throw HttpError.badRequest("provider and id are required");

	const entry = await context.pool.open(request.cwd, request.session);
	await entry.pi.send({ type: "set_model", provider, modelId: id });
	const state = await entry.pi.send<RawSessionState>({ type: "get_state" });
	if (state.model === undefined) throw new Error("pi reported no active model after the switch");
	return toModelChoice(state.model);
}

export async function setThinking(context: BridgeContext, request: BridgeRequest): Promise<{ ok: true }> {
	const level = request.body.level;
	if (typeof level !== "string") throw HttpError.badRequest("level is required");
	const entry = await context.pool.open(request.cwd, request.session);
	await entry.pi.send({ type: "set_thinking_level", level });
	return { ok: true };
}

export async function compact(context: BridgeContext, request: BridgeRequest): Promise<{ ok: true }> {
	const entry = await context.pool.open(request.cwd, request.session);
	await entry.pi.send({ type: "compact" });
	return { ok: true };
}

/**
 * The runtime switches: each one changes this process only, and none of them is written to
 * `settings.json`. The settings dialog keeps that distinction visible rather than saving
 * them, because the same knob has a file-backed twin that only a restart applies.
 */
async function runtimeSwitch(
	context: BridgeContext,
	request: BridgeRequest,
	message: Record<string, unknown>,
): Promise<{ ok: true }> {
	const entry = await context.pool.open(request.cwd, request.session);
	await entry.pi.send(message);
	return { ok: true };
}

function requireBoolean(value: unknown, name: string): boolean {
	if (typeof value !== "boolean") throw HttpError.badRequest(`${name} must be a boolean`);
	return value;
}

function requireQueueMode(value: unknown, name: string): QueueMode {
	if (value !== "all" && value !== "one-at-a-time") {
		throw HttpError.badRequest(`${name} must be "all" or "one-at-a-time"`);
	}
	return value;
}

export async function setAutoCompaction(context: BridgeContext, request: BridgeRequest): Promise<{ ok: true }> {
	const enabled = requireBoolean(request.body.enabled, "enabled");
	return runtimeSwitch(context, request, { type: "set_auto_compaction", enabled });
}

export async function setAutoRetry(context: BridgeContext, request: BridgeRequest): Promise<{ ok: true }> {
	const enabled = requireBoolean(request.body.enabled, "enabled");
	return runtimeSwitch(context, request, { type: "set_auto_retry", enabled });
}

/** Cancels the retry pi is waiting on; a no-op when it is not retrying. */
export async function abortRetry(context: BridgeContext, request: BridgeRequest): Promise<{ ok: true }> {
	return runtimeSwitch(context, request, { type: "abort_retry" });
}

export async function setSteeringMode(context: BridgeContext, request: BridgeRequest): Promise<{ ok: true }> {
	const mode = requireQueueMode(request.body.mode, "mode");
	return runtimeSwitch(context, request, { type: "set_steering_mode", mode });
}

export async function setFollowUpMode(context: BridgeContext, request: BridgeRequest): Promise<{ ok: true }> {
	const mode = requireQueueMode(request.body.mode, "mode");
	return runtimeSwitch(context, request, { type: "set_follow_up_mode", mode });
}

export async function sessionState(
	context: BridgeContext,
	request: BridgeRequest,
): Promise<{ state: SessionState; stats: SessionStats }> {
	/**
	 * A read path answers about the process that already exists, and starts none.
	 *
	 * This used to `pool.open`, so refreshing the telemetry of a session painted from disk
	 * spawned a pi — a GET that rewrote the workspace list and cost 200–450 MB, contradicting
	 * the rule that starting a process is a user action. A session with no process has no
	 * state to report; `openSession` is the call that starts one.
	 */
	const entry =
		request.session !== undefined
			? context.pool.get(request.session)
			: context.pool.liveIn(await resolveWorkspacePath(request.cwd));
	if (entry === undefined) throw HttpError.conflict("that session has no process");
	const [rawState, stats] = await Promise.all([
		entry.pi.send<RawSessionState>({ type: "get_state" }),
		entry.pi.send<SessionStats>({ type: "get_session_stats" }),
	]);
	return { state: toSessionState(rawState), stats };
}
