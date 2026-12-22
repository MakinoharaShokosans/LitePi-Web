/**
 * @vitest-environment jsdom
 *
 * Project settings show project files and their trust state. MCP declarations belong in the
 * MCP pane, and user wide prompts/resources do not belong in a project specific summary.
 */

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ProjectConfigSnapshot } from "../../shared/types.ts";
import { ProjectPane } from "../../web/src/features/settings/panes/ProjectPane.tsx";

const consoleStub = vi.hoisted(() => ({
	projectConfig: vi.fn<() => Promise<ProjectConfigSnapshot>>(),
	projectFile: vi.fn(),
}));

vi.mock("../../web/src/state/console-store.tsx", () => ({ useConsole: () => consoleStub }));

let root: ReturnType<typeof createRoot> | null = null;
let host: HTMLDivElement | null = null;

afterEach(() => {
	act(() => root?.unmount());
	root = null;
	host?.remove();
	host = null;
});

describe("project settings summary", () => {
	it("keeps the project files and trust state without repeating MCP or user wide resources", async () => {
		consoleStub.projectConfig.mockResolvedValue({
			cwd: "/work",
			trust: "trusted",
			trustFile: "/agent/trust.json",
			files: [
				{ name: "settings.json", path: ".pi/settings.json", absolutePath: "/work/.pi/settings.json", exists: true, bytes: 48, updatedAt: undefined, protected: true },
				{ name: "mcp.json", path: ".pi/mcp.json", absolutePath: "/work/.pi/mcp.json", exists: true, bytes: 100, updatedAt: undefined, protected: true },
			],
			agentFiles: [{ name: "review.md", path: "prompts/review.md", absolutePath: "/agent/prompts/review.md", exists: true, bytes: 120, updatedAt: undefined, protected: false }],
			mcp: [{ name: "filesystem", source: "agent", loaded: true, command: "node server.js", transport: "stdio", problems: [] }],
			problems: [],
		});
		host = document.createElement("div");
		document.body.append(host);
		root = createRoot(host);
		await act(async () => root?.render(createElement(ProjectPane)));
		await act(async () => { await Promise.resolve(); });

		expect(host.textContent).toContain(".pi/settings.json");
		expect(host.textContent).not.toContain("已信任");
		expect(host.textContent).not.toContain(".pi/mcp.json");
		expect(host.textContent).not.toContain("MCP 服务器");
		expect(host.textContent).not.toContain("filesystem");
		expect(host.textContent).not.toContain("全局提示词与资源");
		expect(host.textContent).not.toContain("prompts/review.md");
		expect(host.textContent).not.toContain("这一页只读");
	});
});
