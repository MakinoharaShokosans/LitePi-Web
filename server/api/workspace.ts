import type { BootstrapPayload, ProjectSessions, WorkspaceInfo } from "../../shared/types.ts";
import { HttpError } from "../http/http-error.ts";
import { resolveWorkspacePath } from "../runtime/session-pool.ts";
import { deleteSessionFile, listProjects } from "../sessions/index.ts";
import type { BridgeContext, BridgeRequest } from "./context.ts";
import { bootstrap } from "./session.ts";

export async function sessions(context: BridgeContext): Promise<{ projects: ProjectSessions[] }> {
	return { projects: await listProjects(context.config.agentDir) };
}

export async function workspaces(context: BridgeContext): Promise<{ workspaces: WorkspaceInfo[] }> {
	return { workspaces: context.pool.list() };
}

/**
 * Adds a directory to the sidebar and paints its session.
 *
 * No pi process is started: the transcript comes from the session file, and the console
 * starts one only when the operator sends a message or opens a session explicitly.
 */
export async function openWorkspace(
	context: BridgeContext,
	request: BridgeRequest,
): Promise<BootstrapPayload> {
	const path = typeof request.body.path === "string" ? request.body.path : "";
	if (path.trim().length === 0) throw HttpError.badRequest("path is required");
	const cwd = await resolveWorkspacePath(path);
	await context.pool.register(cwd);
	return bootstrap(context, cwd);
}

/** Stops every pi process of one workspace; the console keeps it as a remembered entry. */
export async function closeWorkspace(
	context: BridgeContext,
	request: BridgeRequest,
): Promise<{ workspaces: WorkspaceInfo[] }> {
	await context.pool.closeWorkspace(request.cwd);
	return { workspaces: context.pool.list() };
}

/** Drops a workspace from the console's list for good. */
export async function forgetWorkspace(
	context: BridgeContext,
	request: BridgeRequest,
): Promise<{ workspaces: WorkspaceInfo[] }> {
	await context.pool.forget(request.cwd);
	return { workspaces: context.pool.list() };
}

// ---------------------------------------------------------------------------
// Session lifecycle. Everything below reads the workspace without spawning a pi
// process; only `openSession`, `newSession`, `prompt` and the model commands start one.
// ---------------------------------------------------------------------------

/** Registers a directory for the sidebar; no process, no transcript, no image. */
export async function registerWorkspace(
	context: BridgeContext,
	request: BridgeRequest,
): Promise<{ workspaces: WorkspaceInfo[] }> {
	const path = typeof request.body.path === "string" ? request.body.path : "";
	if (path.trim().length === 0) throw HttpError.badRequest("path is required");
	await context.pool.register(path);
	return { workspaces: context.pool.list() };
}

/** Stops every process; conversations and files stay where they are. Repeating it changes nothing. */
export async function stopAll(
	context: BridgeContext,
	_request: BridgeRequest,
): Promise<{ workspaces: WorkspaceInfo[] }> {
	for (const workspace of context.pool.list()) await context.pool.closeWorkspace(workspace.cwd);
	return { workspaces: context.pool.list() };
}

/**
 * Drops a workspace and every session file under it, after the operator confirmed it.
 *
 * The confirmation is part of the request rather than the UI's own business: the files are
 * gone for good, and a mis-routed POST must not be able to delete a project.
 */
export async function deleteWorkspace(
	context: BridgeContext,
	request: BridgeRequest,
): Promise<{ workspaces: WorkspaceInfo[]; projects: ProjectSessions[] }> {
	if (request.body.confirm !== true) throw HttpError.badRequest("deleting a project needs confirm: true");

	const path = typeof request.body.path === "string" ? request.body.path : request.cwd;
	const cwd = await resolveWorkspacePath(path);

	// The processes go first: a file cannot be deleted out from under a live pi.
	await context.pool.closeWorkspace(cwd);
	const projects = await listProjects(context.config.agentDir);
	for (const project of projects) {
		if (project.cwd !== cwd) continue;
		for (const session of project.sessions) await deleteSessionFile(context.config.agentDir, session.path);
	}
	await context.pool.forget(cwd);
	context.pool.notify({ type: "sessions_changed", workspace: cwd });
	return { workspaces: context.pool.list(), projects: await listProjects(context.config.agentDir) };
}
