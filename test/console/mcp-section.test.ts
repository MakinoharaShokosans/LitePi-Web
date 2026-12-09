/**
 * The MCP pane's two pure decisions: the header numbers, and how a row states itself.
 *
 * The header counts declared servers and whether the trust gate — not `enabled` — is what
 * keeps the rest dark. The row word has to hold for the same three cases from the other
 * side: a server pi loads, one it skips for a reason written on the line, and a project
 * declaration that is skipped only because this directory is not trusted.
 */

import { describe, expect, it } from "vitest";
import type { McpServerView } from "../../shared/types.ts";
import { describeServers, serverState } from "../../web/src/features/settings/panes/McpPane.tsx";

function server(overrides: Partial<McpServerView> = {}): McpServerView {
	return {
		name: "filesystem",
		source: "agent",
		transport: "stdio",
		command: "npx -y @modelcontextprotocol/server-filesystem .",
		loaded: true,
		problems: [],
		...overrides,
	};
}

describe("describeServers", () => {
	it("counts nothing when neither file declares a server", () => {
		expect(describeServers([])).toEqual({ loaded: 0, declared: 0, gated: false });
	});

	it("counts every declaration and every loaded server", () => {
		const servers = [
			server({ name: "filesystem" }),
			server({ name: "docs", transport: "http", command: undefined, url: "https://example.com/mcp" }),
			server({ name: "lint", source: "project" }),
		];

		expect(describeServers(servers)).toEqual({ loaded: 3, declared: 3, gated: false });
	});

	it("calls an unloaded project declaration gated", () => {
		const servers = [server({ name: "filesystem" }), server({ name: "lint", source: "project", loaded: false })];

		expect(describeServers(servers)).toEqual({ loaded: 1, declared: 2, gated: true });
	});

	it("keeps agent rows out of the gate: only a project entry waits for trust", () => {
		// `enabled: false` and `-builtin:mcp` also leave an agent row unloaded, and neither is
		// the trust decision, so the header must not blame the gate for them.
		const servers = [server({ name: "filesystem", loaded: false }), server({ name: "docs", loaded: false })];

		expect(describeServers(servers)).toEqual({ loaded: 0, declared: 2, gated: false });
	});

	it("reports no gate when a trusted project's servers are loaded", () => {
		const servers = [
			server({ name: "filesystem" }),
			server({ name: "lint", source: "project" }),
			server({ name: "extra", source: "project" }),
		];

		expect(describeServers(servers)).toEqual({ loaded: 3, declared: 3, gated: false });
	});

	it("gates on one blocked row even when its namesakes load", () => {
		// The same name declared in both files is two rows: pi replaces the agent one with the
		// project one, and the pane has to count both sides of that.
		const servers = [
			server({ name: "lint", source: "agent" }),
			server({ name: "lint", source: "project", loaded: false, problems: ["only an override: …"] }),
		];

		expect(describeServers(servers)).toEqual({ loaded: 1, declared: 2, gated: true });
	});

	it("counts an empty declaration list after filtering as a gate of zero", () => {
		expect(describeServers([]).gated).toBe(false);
		expect(describeServers([server({ source: "project", loaded: false })]).gated).toBe(true);
	});
});

describe("serverState", () => {
	it("calls a loaded server 已加载, whichever file declared it", () => {
		expect(serverState(server(), "trusted")).toEqual({ label: "已加载", tone: "loaded" });
		expect(serverState(server({ source: "project" }), "undecided")).toEqual({
			label: "已加载",
			tone: "loaded",
		});
	});

	it("names the gate on an unloaded project declaration behind an undecided trust", () => {
		expect(serverState(server({ source: "project", loaded: false }), "undecided")).toEqual({
			label: "被信任门挡住",
			tone: "blocked",
		});
	});

	it("names the gate on an unloaded project declaration behind a declined trust", () => {
		expect(serverState(server({ source: "project", loaded: false }), "declined").label).toBe("被信任门挡住");
	});

	it("does not blame the gate once trust is granted: the reason is on the line", () => {
		// A trusted project skips a server only for `enabled: false` or `-builtin:mcp`, and
		// the row must not send the operator off to approve a directory they approved already.
		expect(serverState(server({ source: "project", loaded: false }), "trusted")).toEqual({
			label: "未加载",
			tone: "blocked",
		});
	});

	it("calls an unloaded agent row 未加载: no trust decision ever reaches that file", () => {
		expect(serverState(server({ loaded: false }), "undecided")).toEqual({
			label: "未加载",
			tone: "blocked",
		});
	});

	it("keeps the blocked tone for every unloaded row, so the badge colour cannot lie", () => {
		const unloaded = [
			serverState(server({ loaded: false }), "undecided"),
			serverState(server({ source: "project", loaded: false }), "trusted"),
			serverState(server({ source: "project", loaded: false }), "declined"),
		];

		expect(unloaded.map((state) => state.tone)).toEqual(["blocked", "blocked", "blocked"]);
	});
});
