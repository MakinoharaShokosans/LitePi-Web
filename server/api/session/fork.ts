/** Forking a conversation: the copy, and the mark the original carries afterwards. */
import type { BootstrapPayload } from "../../../shared/types.ts";
import { HttpError } from "../../http/http-error.ts";
import { appendSessionName, forkSessionFile, listProjects } from "../../sessions/index.ts";
import type { BridgeContext, BridgeRequest } from "../context.ts";
import { bootstrap } from "./bootstrap.ts";

/** How many trailing turns a fork drops; anything unusable means "none". */
function dropTurnsOf(value: unknown): number {
	const parsed = typeof value === "number" ? value : Number.parseInt(String(value ?? ""), 10);
	return Number.isFinite(parsed) && parsed > 0 ? Math.trunc(parsed) : 0;
}

/** The name a fork leaves behind on the conversation it came from. */
const FORKED_MARK = "(已分叉)";

/**
 * Copies everything before `offset` into a new session and starts a process on it.
 *
 * The original keeps its transcript and its process; it is only renamed, so the sidebar
 * shows which of the two the operator has been working in. The new session starts with
 * the same history, which is what makes re-asking a turn safe: nothing is removed from
 * the conversation that already answered it.
 */
export async function forkSession(
	context: BridgeContext,
	request: BridgeRequest,
): Promise<BootstrapPayload> {
	const path = typeof request.body.path === "string" && request.body.path.length > 0
		? request.body.path
		: request.session;
	if (path === undefined || path.length === 0) throw HttpError.badRequest("path is required");

	const entry = context.pool.get(path);
	const cwd = entry?.cwd ?? request.cwd;
	const forked = await forkSessionFile(context.config.agentDir, path, dropTurnsOf(request.body.dropTurns));
	await markForked(context, path);
	const opened = await context.pool.open(cwd, forked.path);
	context.pool.notify({ type: "sessions_changed", workspace: opened.cwd });
	return bootstrap(context, opened.cwd, opened.sessionFile);
}

/** Renames the conversation a fork came from, whichever way that conversation is reachable. */
async function markForked(context: BridgeContext, path: string): Promise<void> {
	const projects = await listProjects(context.config.agentDir);
	const summary = projects.flatMap((project) => project.sessions).find((session) => session.path === path);
	if (summary === undefined) return;
	const base = summary.name ?? summary.preview ?? "会话";
	if (base.endsWith(FORKED_MARK)) return;
	const name = `${base} ${FORKED_MARK}`;

	const entry = context.pool.get(path);
	if (entry !== undefined) {
		await entry.pi.send({ type: "set_session_name", name });
		return;
	}
	await appendSessionName(context.config.agentDir, path, name);
}
