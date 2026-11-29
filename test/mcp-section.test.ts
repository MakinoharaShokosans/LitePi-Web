/**
 * The MCP pane's header numbers: how many declared servers pi would load, and whether the
 * trust gate — not `enabled` — is what keeps the rest dark. The pane prints these as one
 * line, so the arithmetic has to hold for the three things the rows can say: nothing is
 * declared, everything loads, and a project declaration is waiting on trust.
 */

import { describe, expect, it } from "vitest";
import type { McpServerView } from "../shared/types.ts";
import { describeServers } from "../web/src/features/settings/McpSection.tsx";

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
