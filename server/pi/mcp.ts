/**
 * Which MCP servers pi would load for a project, and why some of them would not load.
 *
 * The console reads the two files pi documents itself — `mcp.json` in the agent directory
 * and `.pi/mcp.json` in the project — instead of asking a running session, because the
 * answer is wanted for a project that has no process yet. Both files are hand-edited, so
 * an unusable entry becomes a line in `problems` (or on its row) and never an exception:
 * one broken server must not hide the others or break the panel. Nothing is written here;
 * this is a read-only view of what pi would do on its next start.
 *
 * Entry-level faults stay on the row they belong to, so the console can show them beside
 * the server; file-level faults and the notes that affect every row go to `problems`.
 */

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { McpServerView } from "../../shared/types.ts";
import { describeJsonError } from "../http/json-error.ts";

const AGENT_FILE = "mcp.json";
const PROJECT_FILE = join(".pi", "mcp.json");

/** One `mcpServers` member as declared, before any validation. */
interface Declaration {
	name: string;
	entry: unknown;
}

interface McpOptions {
	/** False when `extensions` lists `-builtin:mcp`: pi then loads no server at all. */
	mcpEnabled: boolean;
	/** Project configuration is read only after project trust is granted. */
	projectTrusted: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** `args` as pi wants it: every element a string, so nothing is passed as a shell word. */
function isStringArray(value: unknown): value is string[] {
	return Array.isArray(value) && value.every((item) => typeof item === "string");
}

/** The `mcpServers` entries of one file, in declaration order; file faults land in `problems`. */
async function readDeclarations(path: string, problems: string[]): Promise<Declaration[]> {
	// A missing file is how pi sees "no servers from this scope", not a fault.
	const text = await readFile(path, "utf8").catch(() => null);
	if (text === null) return [];

	let parsed: unknown;
	try {
		parsed = JSON.parse(text);
	} catch (cause) {
		problems.push(`${path} is not valid JSON: ${describeJsonError(text, cause)}`);
		return [];
	}
	if (!isRecord(parsed)) {
		problems.push(`${path} is not a JSON object, so pi reads no servers from it`);
		return [];
	}
	if (parsed.mcpServers === undefined) return [];
	if (!isRecord(parsed.mcpServers)) {
		problems.push(`${path} has an mcpServers value that is not an object, so pi reads no servers from it`);
		return [];
	}
	return Object.entries(parsed.mcpServers).map(([name, entry]) => ({ name, entry }));
}

interface DescribedEntry {
	transport: McpServerView["transport"];
	command?: string;
	url?: string;
	problems: string[];
	/** True when the entry carries neither `command` nor `url`: on a project it is a pure override. */
	overridesOnly: boolean;
}

/** The transport, the display strings and the faults of one entry. */
function describeEntry(entry: unknown): DescribedEntry {
	if (!isRecord(entry)) {
		return {
			transport: "unknown",
			problems: ["the entry is not a JSON object, so pi skips it"],
			overridesOnly: false,
		};
	}

	const problems: string[] = [];
	const { command, url, args } = entry;
	const hasCommand = typeof command === "string";
	const hasUrl = typeof url === "string";
	if (command !== undefined && !hasCommand) {
		problems.push("command is not a string, so pi cannot start this server");
	}
	if (url !== undefined && !hasUrl) {
		problems.push("url is not a string, so pi cannot reach this server");
	}
	if (args !== undefined && !isStringArray(args)) {
		problems.push("args is not an array of strings");
	}
	if (command !== undefined && url !== undefined) {
		problems.push("the entry declares both command and url, and pi rejects it");
	}

	// A command wins over a URL for the transport, matching pi's rule that `command`
	// selects stdio; an entry with neither is only meaningful as a project override.
	const transport = hasCommand ? "stdio" : hasUrl ? "http" : "unknown";
	const argumentList = isStringArray(args) ? args : [];
	const display = hasCommand ? [command, ...argumentList].join(" ") : undefined;

	return {
		transport,
		...(display === undefined ? {} : { command: display }),
		...(hasUrl ? { url } : {}),
		problems,
		overridesOnly: command === undefined && url === undefined,
	};
}

/** One row of the panel, with the reason it would or would not be loaded. */
function serverView(
	name: string,
	source: McpServerView["source"],
	entry: unknown,
	options: McpOptions,
	replacesAgentEntry: boolean,
): McpServerView {
	const described = describeEntry(entry);
	const problems = [...described.problems];

	if (source === "project" && described.overridesOnly) {
		// pi keeps the agent entry's command, url, env and headers here and only takes the
		// flags, so this is a note about the row's meaning rather than an error.
		problems.push(
			replacesAgentEntry
				? "only an override: it sets enabled and exposure of the agent-level server of the same name, keeping its command, url and env"
				: "only an override, but no agent-level server has this name, so pi has nothing to connect",
		);
	} else if (source === "project" && replacesAgentEntry) {
		problems.push("replaces the agent-level server of the same name");
	}

	const enabled = isRecord(entry) ? entry.enabled : undefined;
	return {
		name,
		source,
		transport: described.transport,
		...(described.command === undefined ? {} : { command: described.command }),
		...(described.url === undefined ? {} : { url: described.url }),
		// An untrusted project file is never read, and one server can opt out with `enabled: false`.
		loaded: options.mcpEnabled && (source === "agent" || options.projectTrusted) && enabled !== false,
		problems,
	};
}

/**
 * Every MCP server pi would consider for one project: the agent's servers first, then the
 * project's, each in the order the file declares them. Names may repeat across the two
 * sources, because pi resolves a repeat by replacing the agent entry with the project one,
 * and the panel has to show both sides of that.
 */
export async function readMcpServers(
	agentDir: string,
	cwd: string,
	options: McpOptions,
): Promise<{ servers: McpServerView[]; problems: string[] }> {
	const problems: string[] = [];
	const agent = await readDeclarations(join(agentDir, AGENT_FILE), problems);
	const project = await readDeclarations(join(cwd, PROJECT_FILE), problems);
	const agentNames = new Set(agent.map((declaration) => declaration.name));

	const servers: McpServerView[] = [];
	for (const { name, entry } of agent) {
		servers.push(serverView(name, "agent", entry, options, false));
	}
	for (const { name, entry } of project) {
		servers.push(serverView(name, "project", entry, options, agentNames.has(name)));
	}

	if (!options.mcpEnabled) {
		// Rows stay listed so the panel can explain the switch, but none of them connects.
		problems.push("`extensions` lists `-builtin:mcp`, which disables builtin:mcp, so pi loads none of these servers");
	}

	return { servers, problems };
}
