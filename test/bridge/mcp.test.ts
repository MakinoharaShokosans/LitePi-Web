/**
 * The MCP panel's data: which servers pi would load for one project, and what is wrong
 * with the ones it would not. Both `mcp.json` files are hand-edited, so every case here
 * leans on the same promise — one bad file or entry is reported, never thrown.
 */

import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { McpServerView } from "../../shared/types.ts";
import { readMcpServers } from "../../server/pi/mcp.ts";

const TRUSTED = { mcpEnabled: true, projectTrusted: true };

let root: string;
let agentDir: string;
let cwd: string;

beforeEach(async () => {
	root = await mkdtemp(join(tmpdir(), "litepi-mcp-"));
	agentDir = join(root, "agent");
	cwd = join(root, "project");
	await mkdir(agentDir, { recursive: true });
	await mkdir(cwd, { recursive: true });
});

afterEach(async () => {
	await rm(root, { recursive: true, force: true });
});

/** Writes `<agentDir>/mcp.json`; a string is taken as the raw file text. */
async function writeAgentFile(document: unknown): Promise<void> {
	await writeFile(join(agentDir, "mcp.json"), typeof document === "string" ? document : JSON.stringify(document));
}

/** Writes `<cwd>/.pi/mcp.json`; a string is taken as the raw file text. */
async function writeProjectFile(document: unknown): Promise<void> {
	await mkdir(join(cwd, ".pi"), { recursive: true });
	await writeFile(join(cwd, ".pi", "mcp.json"), typeof document === "string" ? document : JSON.stringify(document));
}

function rowOf(result: { servers: McpServerView[] }, name: string, source: McpServerView["source"]): McpServerView {
	const found = result.servers.find((server) => server.name === name && server.source === source);
	expect(found, `${source} row ${name}`).toBeDefined();
	return found as McpServerView;
}

describe("readMcpServers", () => {
	it("lists the agent's servers first, then the project's, each in file order", async () => {
		await writeAgentFile({
			mcpServers: {
				filesystem: { command: "npx", args: ["-y", "server-filesystem", "."] },
				docs: { url: "https://example.com/mcp" },
			},
		});
		await writeProjectFile({
			mcpServers: { lint: { command: "uvx", args: ["lint-mcp"] }, extra: { url: "https://example.test/mcp" } },
		});

		const result = await readMcpServers(agentDir, cwd, TRUSTED);

		expect(result.servers.map((server) => [server.name, server.source])).toEqual([
			["filesystem", "agent"],
			["docs", "agent"],
			["lint", "project"],
			["extra", "project"],
		]);
		expect(result.problems).toEqual([]);
	});

	it("describes a stdio server by its command line and an http server by its url", async () => {
		await writeAgentFile({
			mcpServers: {
				filesystem: { command: "npx", args: ["-y", "@modelcontextprotocol/server-filesystem", "."] },
				bare: { command: "uvx" },
				docs: { url: "https://example.com/mcp", headers: { Authorization: "Bearer ${DOCS_TOKEN}" } },
			},
		});

		const result = await readMcpServers(agentDir, cwd, TRUSTED);

		expect(rowOf(result, "filesystem", "agent")).toMatchObject({
			transport: "stdio",
			command: "npx -y @modelcontextprotocol/server-filesystem .",
			loaded: true,
			problems: [],
		});
		expect(rowOf(result, "filesystem", "agent").url).toBeUndefined();
		expect(rowOf(result, "bare", "agent").command).toBe("uvx");
		expect(rowOf(result, "docs", "agent")).toMatchObject({ transport: "http", url: "https://example.com/mcp", loaded: true });
		expect(rowOf(result, "docs", "agent").command).toBeUndefined();
	});

	it("keeps a project entry that only overrides the agent server of the same name", async () => {
		await writeAgentFile({ mcpServers: { internal: { command: "npx", args: ["internal-mcp"] } } });
		await writeProjectFile({ mcpServers: { internal: { enabled: false, exposure: "hidden" } } });

		const result = await readMcpServers(agentDir, cwd, TRUSTED);

		expect(result.servers).toHaveLength(2);
		expect(rowOf(result, "internal", "agent")).toMatchObject({ transport: "stdio", loaded: true });
		const override = rowOf(result, "internal", "project");
		expect(override).toMatchObject({ transport: "unknown", loaded: false });
		expect(override.command).toBeUndefined();
		expect(override.url).toBeUndefined();
		expect(override.problems.join("\n")).toContain("only an override");
		expect(override.problems.join("\n")).toContain("agent-level server of the same name");
	});

	it("leaves an `enabled: false` server in the list without loading it", async () => {
		await writeAgentFile({ mcpServers: { quiet: { command: "npx", enabled: false } } });

		const result = await readMcpServers(agentDir, cwd, TRUSTED);

		expect(result.servers).toHaveLength(1);
		expect(rowOf(result, "quiet", "agent")).toMatchObject({ transport: "stdio", loaded: false, problems: [] });
	});

	it("loads nothing when `extensions` disables builtin:mcp", async () => {
		await writeAgentFile({ mcpServers: { filesystem: { command: "npx" } } });
		await writeProjectFile({ mcpServers: { lint: { command: "uvx" } } });

		const result = await readMcpServers(agentDir, cwd, { mcpEnabled: false, projectTrusted: true });

		expect(result.servers.map((server) => server.loaded)).toEqual([false, false]);
		expect(result.problems.join("\n")).toContain("`extensions` lists `-builtin:mcp`");
		expect(result.problems.join("\n")).toContain("loads none of these servers");
	});

	it("loads no project server while the project is untrusted, and every agent server", async () => {
		await writeAgentFile({ mcpServers: { filesystem: { command: "npx" } } });
		await writeProjectFile({ mcpServers: { lint: { command: "uvx" } } });

		const result = await readMcpServers(agentDir, cwd, { mcpEnabled: true, projectTrusted: false });

		expect(rowOf(result, "filesystem", "agent").loaded).toBe(true);
		expect(rowOf(result, "lint", "project").loaded).toBe(false);
	});

	it("shows a name declared in both files once per source and says the project replaces it", async () => {
		await writeAgentFile({ mcpServers: { tools: { command: "npx", args: ["agent-tools"] } } });
		await writeProjectFile({ mcpServers: { tools: { command: "node", args: ["project-tools.js"] } } });

		const result = await readMcpServers(agentDir, cwd, TRUSTED);

		expect(result.servers.map((server) => [server.name, server.source])).toEqual([
			["tools", "agent"],
			["tools", "project"],
		]);
		expect(rowOf(result, "tools", "agent").command).toBe("npx agent-tools");
		expect(rowOf(result, "tools", "project").command).toBe("node project-tools.js");
		expect(rowOf(result, "tools", "project").problems.join("\n")).toContain("replaces the agent-level server of the same name");
	});

	it("returns nothing for a workspace and an agent directory with no mcp.json", async () => {
		const result = await readMcpServers(agentDir, cwd, TRUSTED);

		expect(result).toEqual({ servers: [], problems: [] });
		// Reading must not create the file it looked for.
		expect(existsSync(join(cwd, ".pi", "mcp.json"))).toBe(false);
		expect(existsSync(join(agentDir, "mcp.json"))).toBe(false);
	});

	it("reports a file that is not valid JSON instead of throwing", async () => {
		await writeAgentFile('{"mcpServers": {');

		const result = await readMcpServers(agentDir, cwd, TRUSTED);

		expect(result.servers).toEqual([]);
		expect(result.problems.join("\n")).toContain("mcp.json is not valid JSON");
	});

	it("reports a file that is not a JSON object", async () => {
		await writeProjectFile("[]");

		const result = await readMcpServers(agentDir, cwd, TRUSTED);

		expect(result.servers).toEqual([]);
		expect(result.problems.join("\n")).toContain(".pi/mcp.json is not a JSON object");
	});

	it("reports an mcpServers value that is not an object", async () => {
		await writeAgentFile({ mcpServers: [{ command: "npx" }] });

		const result = await readMcpServers(agentDir, cwd, TRUSTED);

		expect(result.servers).toEqual([]);
		expect(result.problems.join("\n")).toContain("mcpServers value that is not an object");
	});

	it("reports an entry that is not an object", async () => {
		await writeAgentFile({ mcpServers: { broken: "npx server" } });

		const result = await readMcpServers(agentDir, cwd, TRUSTED);

		expect(rowOf(result, "broken", "agent")).toMatchObject({ transport: "unknown" });
		expect(rowOf(result, "broken", "agent").problems.join("\n")).toContain("the entry is not a JSON object");
	});

	it("reports a command that is not a string", async () => {
		await writeAgentFile({ mcpServers: { weird: { command: ["npx", "-y"], url: "https://example.com/mcp" } } });

		const result = await readMcpServers(agentDir, cwd, TRUSTED);

		const row = rowOf(result, "weird", "agent");
		expect(row.problems.join("\n")).toContain("command is not a string");
		expect(row).toMatchObject({ transport: "http", url: "https://example.com/mcp" });
		expect(row.command).toBeUndefined();
	});

	it("reports a url that is not a string", async () => {
		await writeAgentFile({ mcpServers: { docs: { command: "npx", url: 917 } } });

		const row = rowOf(await readMcpServers(agentDir, cwd, TRUSTED), "docs", "agent");

		expect(row.problems.join("\n")).toContain("url is not a string");
		expect(row).toMatchObject({ transport: "stdio", command: "npx" });
		expect(row.url).toBeUndefined();
	});

	it("reports args that are not an array of strings", async () => {
		await writeAgentFile({ mcpServers: { filesystem: { command: "npx", args: ["-y", 42] } } });

		const row = rowOf(await readMcpServers(agentDir, cwd, TRUSTED), "filesystem", "agent");

		expect(row.problems.join("\n")).toContain("args is not an array of strings");
		expect(row).toMatchObject({ transport: "stdio", command: "npx" });
	});

	it("reports an entry that declares both command and url", async () => {
		await writeAgentFile({ mcpServers: { confused: { command: "npx", url: "https://example.com/mcp" } } });

		const row = rowOf(await readMcpServers(agentDir, cwd, TRUSTED), "confused", "agent");

		expect(row.problems.join("\n")).toContain("declares both command and url");
		expect(row).toMatchObject({ transport: "stdio", command: "npx", url: "https://example.com/mcp" });
	});
});
