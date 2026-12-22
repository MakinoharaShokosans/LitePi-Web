/**
 * The route table: one entry per endpoint the console may call.
 *
 * The handlers themselves live in `../api/`, one module per domain and re-exported by
 * `./routes.ts`. What is here is the pairing of a method and a path with one of them — the
 * single place a new endpoint has to be named, kept out of `main.ts` so that file is about
 * starting a process rather than about listing the surface.
 */

import type { BridgeContext, BridgeRequest } from "../api/context.ts";
import type { BridgeConfig } from "../config.ts";
import * as api from "./routes.ts";

export interface Route {
	method: "GET" | "POST";
	path: string;
	handle: (request: BridgeRequest) => Promise<unknown>;
}

/** `?cwd=` wins for GET, the JSON body wins for POST, otherwise the current workspace. */
export function resolveCwd(
	config: BridgeConfig,
	method: string,
	url: URL,
	body: Record<string, unknown>,
): string {
	const raw = method === "GET" ? url.searchParams.get("cwd") : body.cwd;
	return typeof raw === "string" && raw.trim().length > 0 ? raw : config.cwd;
}

export function createRouteTable(context: BridgeContext): Route[] {
	return [
		{ method: "GET", path: "/api/bootstrap", handle: (request) => api.bootstrap(context, request.cwd, request.session) },
		{ method: "GET", path: "/api/sessions", handle: () => api.sessions(context) },
		{ method: "GET", path: "/api/workspaces", handle: () => api.workspaces(context) },
		{ method: "GET", path: "/api/files", handle: (request) => api.files(request) },
		{ method: "GET", path: "/api/state", handle: (request) => api.sessionState(context, request) },
		// A stranger may reach this one; it must not describe the machine behind it.
		{ method: "GET", path: "/api/health", handle: async () => ({ ok: true }) },
		{ method: "GET", path: "/api/messages", handle: (request) => api.messagePage(context, request) },
		{ method: "GET", path: "/api/preflight", handle: (request) => api.preflight(context, request) },
		{ method: "POST", path: "/api/workspace", handle: (request) => api.openWorkspace(context, request) },
		{
			method: "POST",
			path: "/api/workspace/register",
			handle: (request) => api.registerWorkspace(context, request),
		},
		{
			method: "POST",
			path: "/api/workspace/delete",
			handle: (request) => api.deleteWorkspace(context, request),
		},
		{
			method: "POST",
			path: "/api/workspaces/stop-all",
			handle: (request) => api.stopAll(context, request),
		},
		{ method: "POST", path: "/api/session/open", handle: (request) => api.openSession(context, request) },
		{
			method: "POST",
			path: "/api/workspace/close",
			handle: (request) => api.closeWorkspace(context, request),
		},
		{
			method: "POST",
			path: "/api/workspace/forget",
			handle: (request) => api.forgetWorkspace(context, request),
		},
		{ method: "GET", path: "/api/settings", handle: (request) => api.settings(context, request) },
		{ method: "POST", path: "/api/settings", handle: (request) => api.saveSettings(context, request) },
		{ method: "GET", path: "/api/project-config", handle: (request) => api.projectConfig(context, request) },
		{ method: "GET", path: "/api/project-file", handle: (request) => api.projectFile(context, request) },
		{ method: "GET", path: "/api/fs", handle: (request) => api.browse(context, request) },
		{ method: "POST", path: "/api/fs/open", handle: (request) => api.openFolder(context, request) },
		{ method: "GET", path: "/api/skills", handle: (request) => api.skills(context, request) },
		{ method: "GET", path: "/api/skill", handle: (request) => api.skill(context, request) },
		{ method: "GET", path: "/api/providers", handle: (request) => api.providers(context, request) },
		{
			method: "POST",
			path: "/api/providers",
			handle: (request) => api.saveProviderConfig(context, request),
		},
		{
			method: "POST",
			path: "/api/providers/remove",
			handle: (request) => api.removeProviderConfig(context, request),
		},
		{
			method: "POST",
			path: "/api/providers/key",
			handle: (request) => api.saveProviderKeyConfig(context, request),
		},
		{
			method: "POST",
			path: "/api/providers/signout",
			handle: (request) => api.signOutProviderConfig(context, request),
		},
		{
			method: "POST",
			path: "/api/providers/sync-models",
			handle: () => api.syncProviderModelsConfig(context),
		},
		{
			method: "POST",
			path: "/api/providers/probe",
			handle: (request) => api.probeProviderConfig(context, request),
		},
		{
			method: "POST",
			path: "/api/models/reload",
			handle: (request) => api.reloadModels(context, request),
		},
		{ method: "POST", path: "/api/prompt", handle: (request) => api.prompt(context, request) },
		{ method: "POST", path: "/api/abort", handle: (request) => api.abort(context, request) },
		{ method: "POST", path: "/api/queue/clear", handle: (request) => api.clearQueue(context, request) },
		{ method: "POST", path: "/api/model", handle: (request) => api.setModel(context, request) },
		{ method: "POST", path: "/api/thinking", handle: (request) => api.setThinking(context, request) },
		{ method: "POST", path: "/api/compact", handle: (request) => api.compact(context, request) },
		{ method: "POST", path: "/api/auto-compaction", handle: (request) => api.setAutoCompaction(context, request) },
		{ method: "POST", path: "/api/auto-retry", handle: (request) => api.setAutoRetry(context, request) },
		{ method: "POST", path: "/api/retry/abort", handle: (request) => api.abortRetry(context, request) },
		{ method: "POST", path: "/api/steering-mode", handle: (request) => api.setSteeringMode(context, request) },
		{ method: "POST", path: "/api/follow-up-mode", handle: (request) => api.setFollowUpMode(context, request) },
		{ method: "POST", path: "/api/session/new", handle: (request) => api.newSession(context, request) },
		{ method: "POST", path: "/api/session/fork", handle: (request) => api.forkSession(context, request) },
		{ method: "POST", path: "/api/session/stop", handle: (request) => api.stopSession(context, request) },
		{ method: "POST", path: "/api/session/rename", handle: (request) => api.renameSession(context, request) },
		{ method: "POST", path: "/api/session/delete", handle: (request) => api.deleteSession(context, request) },
		{ method: "POST", path: "/api/extension-ui", handle: (request) => api.extensionUi(context, request) },
		{ method: "POST", path: "/api/diff", handle: (request) => api.turnDiff(context, request) },
		{ method: "POST", path: "/api/revert", handle: (request) => api.revertFiles(context, request) },
	];
}
