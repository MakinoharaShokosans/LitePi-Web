import { describe, expect, it, vi } from "vitest";
import type { BootstrapPayload } from "../../web/src/api/types.ts";
import { startInitialSession } from "../../web/src/state/store/effects.ts";

const payload = (process: "running" | "stopped"): BootstrapPayload => ({
	project: { cwd: "/work", name: "work" }, workspaces: [], projects: [], process,
	state: { sessionId: "s1", sessionFile: "/work/chat.jsonl", thinkingLevel: "off", isStreaming: false, isCompacting: false, autoCompactionEnabled: true, messageCount: 1, pendingMessageCount: 0 },
	models: [], thinkingLevels: [], commands: [], stats: null, messages: [], compactions: [],
} as unknown as BootstrapPayload);

describe("initial session startup", () => {
	it("starts the first selected bridge conversation when its process is stopped", () => {
		const openSession = vi.fn(() => Promise.resolve(undefined));
		startInitialSession(payload("stopped"), "bridge", openSession);
		expect(openSession).toHaveBeenCalledWith("/work", "/work/chat.jsonl");
	});

	it("does not restart an already running session or start a demo session", () => {
		const openSession = vi.fn(() => Promise.resolve(undefined));
		startInitialSession(payload("running"), "bridge", openSession);
		startInitialSession(payload("stopped"), "demo", openSession);
		expect(openSession).not.toHaveBeenCalled();
	});
});
