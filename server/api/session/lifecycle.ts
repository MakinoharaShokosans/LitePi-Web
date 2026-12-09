/** Starting, opening, renaming, stopping and deleting a session. */
import type { BootstrapPayload, ProjectSessions, WorkspaceInfo } from "../../../shared/types.ts";
import { HttpError } from "../../http/http-error.ts";
import { appendSessionName, deleteSessionFile, listProjects } from "../../sessions/index.ts";
import type { BridgeContext, BridgeRequest } from "../context.ts";
import { bootstrap } from "./bootstrap.ts";
import { hasSessionFile, requireSessionFile } from "./transcript.ts";

/** Starts a new conversation in a process of its own, so other sessions keep running. */
export async function newSession(
	context: BridgeContext,
	request: BridgeRequest,
): Promise<BootstrapPayload> {
	const entry = await context.pool.fresh(request.cwd);
	context.pool.notify({ type: "sessions_changed", workspace: entry.cwd });
	return bootstrap(context, entry.cwd, entry.sessionFile);
}

/** Opens one session explicitly: this is the only path that may spawn on a click. */
export async function openSession(
	context: BridgeContext,
	request: BridgeRequest,
): Promise<BootstrapPayload> {
	const path = typeof request.body.path === "string" ? request.body.path : request.session;
	if (path === undefined || path.length === 0) throw HttpError.badRequest("path is required");
	const entry = await context.pool.open(request.cwd, path);
	return bootstrap(context, entry.cwd, entry.sessionFile);
}

/**
 * Renames a session. A session that has a process is renamed through it so its
 * in-memory title follows; any other session gets a `session_info` entry, which
 * is the same record pi writes itself.
 */
export async function renameSession(
	context: BridgeContext,
	request: BridgeRequest,
): Promise<{ projects: ProjectSessions[] }> {
	const path = typeof request.body.path === "string" ? request.body.path : "";
	const name = typeof request.body.name === "string" ? request.body.name.trim() : "";
	if (path.length === 0 || name.length === 0) throw HttpError.badRequest("path and name are required");

	const entry = context.pool.get(path);
	if (entry !== undefined) {
		await entry.pi.send({ type: "set_session_name", name });
		return { projects: await listProjects(context.config.agentDir) };
	}

	await requireSessionFile(path);
	await appendSessionName(context.config.agentDir, path, name);
	return { projects: await listProjects(context.config.agentDir) };
}

/** Stops one session's process and leaves the session file alone. */
export async function stopSession(
	context: BridgeContext,
	request: BridgeRequest,
): Promise<{ workspaces: WorkspaceInfo[] }> {
	const path = typeof request.body.path === "string" ? request.body.path : "";
	if (path.length === 0) throw HttpError.badRequest("path is required");
	await context.pool.close(path);
	return { workspaces: context.pool.list() };
}

/**
 * Deletes a session file; a process still holding it is stopped first.
 *
 * A session pi has not written to disk yet is only a process. Stopping that process is the
 * whole delete: it must not be reported as "no such session", because the row the operator
 * clicked was real and is now gone.
 */
export async function deleteSession(
	context: BridgeContext,
	request: BridgeRequest,
): Promise<{ projects: ProjectSessions[] }> {
	const path = typeof request.body.path === "string" ? request.body.path : "";
	if (path.length === 0) throw HttpError.badRequest("path is required");

	const entry = context.pool.get(path);
	if (entry !== undefined) await context.pool.close(path);
	const workspace = entry?.cwd ?? request.cwd;

	const exists = await hasSessionFile(path);
	if (exists) {
		await deleteSessionFile(context.config.agentDir, path);
	} else {
		// A leftover row from an older bridge, with neither a process nor a file.
		if (entry === undefined) throw HttpError.notFound("this session has no file yet: it is written by the first message");
	}
	context.pool.notify({ type: "sessions_changed", workspace });
	return { projects: await listProjects(context.config.agentDir) };
}
