import type { McpServerView, ProjectConfigSnapshot, SettingScope, SettingsSnapshot } from "../../shared/types.ts";
import { HttpError } from "../http/http-error.ts";
import { readMcpServers } from "../pi/mcp.ts";
import { readAgentFiles, readProjectFiles, readTrust } from "../pi/project-files.ts";
import { readSettings, writeSettingsPatch } from "../pi/settings.ts";
import type { BridgeContext, BridgeRequest } from "./context.ts";

// ---------------------------------------------------------------------------
// Settings. Three mechanisms, three answers: the live ones above, the agent
// directory's file here, and the project's own configuration next to it.
// ---------------------------------------------------------------------------

function requireScope(value: unknown): SettingScope {
	if (value !== "agent" && value !== "project") throw HttpError.badRequest(`scope must be "agent" or "project"`);
	return value;
}

export async function settings(context: BridgeContext, request: BridgeRequest): Promise<SettingsSnapshot> {
	const scope = requireScope(request.body.scope);
	return readSettings(context.config.agentDir, request.cwd, scope);
}

/**
 * Writes only the fields that changed, then leaves the restart to the console: two fields
 * in one save must not cost two restarts, and a turn in flight must not lose its answer.
 */
export async function saveSettings(context: BridgeContext, request: BridgeRequest): Promise<SettingsSnapshot> {
	const scope = requireScope(request.body.scope);
	const patch = request.body.patch;
	if (typeof patch !== "object" || patch === null || Array.isArray(patch)) {
		throw HttpError.badRequest("patch must be an object of setting path → value");
	}
	return writeSettingsPatch(context.config.agentDir, request.cwd, scope, patch as Record<string, unknown>);
}

/**
 * Whether built-in extensions are on. The last list that names `builtin:mcp` decides, so a
 * project entry overrides the agent directory's — which is what pi does.
 */
function extensionSwitch(lists: unknown[]): boolean {
	let enabled = true;
	for (const list of lists) {
		if (!Array.isArray(list)) continue;
		for (const entry of list) {
			if (entry === "-builtin:mcp") enabled = false;
			else if (entry === "+builtin:mcp" || entry === "builtin:mcp") enabled = true;
		}
	}
	return enabled;
}

/** Everything a project carries for pi, and what project trust decides about it. */
export async function projectConfig(context: BridgeContext, request: BridgeRequest): Promise<ProjectConfigSnapshot> {
	const cwd = request.cwd;
	const agentDir = context.config.agentDir;
	const [project, agent, trust, agentSettings, projectSettings] = await Promise.all([
		readProjectFiles(cwd),
		readAgentFiles(agentDir),
		readTrust(agentDir, cwd),
		readSettings(agentDir, null, "agent"),
		readSettings(agentDir, cwd, "project"),
	]);
	const mcpEnabled = extensionSwitch([agentSettings.values.extensions, projectSettings.values.extensions]);
	const mcp = await readMcpServers(agentDir, cwd, {
		mcpEnabled,
		projectTrusted: trust.trust === "trusted",
	});
	const problems = [...project.problems, ...agent.problems, ...trust.problems, ...mcp.problems];
	// A project file the console is showing but pi would ignore needs saying out loud.
	if (trust.trust !== "trusted" && project.files.some((file) => file.exists && file.protected)) {
		problems.push("这个目录没有被 pi 信任，.pi 里的设置、MCP、扩展开关都不会被加载");
	}
	const servers: McpServerView[] = mcp.servers;
	return {
		cwd,
		trust: trust.trust,
		trustFile: trust.trustFile,
		files: project.files,
		agentFiles: agent.agentFiles,
		mcp: servers,
		problems,
	};
}
