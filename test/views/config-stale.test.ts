/**
 * @vitest-environment jsdom
 *
 * A config that was written but is not in effect yet (#16, #26).
 *
 * pi reads `models.json` and `auth.json` once at startup, so a save leaves the running
 * session on the old files. The console has to say so (`configStale`), apply it when the
 * turn that was running ends, and keep saying so when the restart fails.
 */

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BootstrapPayload, BridgeEvent, PiEvent, ProviderSnapshot, SessionStats } from "../../web/src/api/types.ts";
import {
	ConsoleProvider,
	type ConsoleContextValue,
	type ConsoleState,
	useConsole,
} from "../../web/src/state/console-store.tsx";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const stats: SessionStats = {
	sessionId: "s1",
	userMessages: 0,
	assistantMessages: 0,
	toolCalls: 0,
	toolResults: 0,
	totalMessages: 0,
	tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
	cost: 0,
};

const SESSION = "/sessions/s1.jsonl";
const CWD = "/work";

const snapshot: ProviderSnapshot = { modelsFile: "/agent/models.json", authFile: "/agent/auth.json", providers: [], catalog: [] };

function payload(overrides: Partial<BootstrapPayload> = {}): BootstrapPayload {
	return {
		project: { cwd: CWD, name: "work" },
		workspaces: [],
		projects: [],
		process: "running",
		state: {
			sessionId: "s1",
			sessionFile: SESSION,
			thinkingLevel: "off",
			isStreaming: false,
			isCompacting: false,
			autoCompactionEnabled: true,
			messageCount: 0,
			pendingMessageCount: 0,
		},
		models: [],
		thinkingLevels: ["off"],
		commands: [],
		stats,
		messages: [],
		compactions: [],
		...overrides,
	};
}

/** The transport, replaced wholesale: these tests decide what the bridge answers. */
const bridge = vi.hoisted(() => ({
	mode: "bridge" as "bridge" | "demo",
	payload: null as unknown as BootstrapPayload,
	listeners: [] as Array<(event: PiEvent | BridgeEvent, workspace?: string, session?: string) => void>,
	bootstrap: vi.fn(),
	auth: vi.fn(async () => ({ required: false, authenticated: true })),
	setWorkspace: vi.fn(),
	setSession: vi.fn(),
	subscribe: vi.fn((onEvent: (event: PiEvent | BridgeEvent, workspace?: string, session?: string) => void) => {
		bridge.listeners.push(onEvent);
		return () => {
			bridge.listeners = bridge.listeners.filter((listener) => listener !== onEvent);
		};
	}),
	sessions: vi.fn(async () => []),
	liveState: vi.fn(async () => ({ state: payload().state, stats })),
	saveProvider: vi.fn(async () => snapshot),
	removeProvider: vi.fn(async () => snapshot),
	setProviderKey: vi.fn(async () => snapshot),
	signOutProvider: vi.fn(async () => snapshot),
	reloadModels: vi.fn(),
}));

vi.mock("../../web/src/api/client.ts", () => ({ apiClient: bridge }));

interface Mounted {
	console: () => ConsoleContextValue;
	state: () => ConsoleState;
	emit: (event: PiEvent | BridgeEvent) => void;
	frame: () => Promise<void>;
	unmount: () => void;
}

let mounted: Mounted | null = null;
let painted: ConsoleContextValue | null = null;

async function mount(): Promise<Mounted> {
	function Probe() {
		painted = useConsole();
		return null;
	}
	const root = createRoot(document.createElement("div"));
	await act(async () => {
		root.render(createElement(ConsoleProvider, null, createElement(Probe)));
	});
	if (painted === null) throw new Error("the provider did not paint");
	const read = (): ConsoleContextValue => {
		if (painted === null) throw new Error("the provider unmounted");
		return painted;
	};
	const frame = async (): Promise<void> => {
		await act(async () => {
			await new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()));
		});
	};
	mounted = {
		console: read,
		state: () => read().state,
		emit: (event) => {
			for (const listener of bridge.listeners) listener(event, CWD, SESSION);
		},
		frame,
		unmount: () => {
			act(() => root.unmount());
			painted = null;
		},
	};
	return mounted;
}

/** One settle of the painted session's turn, as the stream delivers it. */
async function settle(): Promise<void> {
	if (mounted === null) throw new Error("no console");
	await act(async () => {
		mounted?.emit({ type: "agent_settled", aborted: false });
	});
	await mounted.frame();
}

beforeEach(() => {
	bridge.mode = "bridge";
	bridge.payload = payload();
	bridge.bootstrap.mockImplementation(async () => bridge.payload);
	bridge.listeners = [];
	bridge.reloadModels.mockReset();
	bridge.reloadModels.mockImplementation(async () => bridge.payload);
	bridge.saveProvider.mockClear();
	bridge.setProviderKey.mockClear();
	bridge.removeProvider.mockClear();
	bridge.signOutProvider.mockClear();
});

afterEach(() => {
	mounted?.unmount();
	mounted = null;
});

describe("a saved config (#16)", () => {
	it("marks the running session as stale after a save", async () => {
		const console = await mount();
		expect(console.state().configStale).toBe(false);

		const saved = await act(async () => console.console().saveProvider({ id: "p", baseUrl: "https://x", api: "openai", models: [] }));
		expect(saved).toBe(snapshot);
		expect(console.state().configStale).toBe(true);
	});

	it("marks it for a key, a removal and a sign-out too", async () => {
		const console = await mount();
		await act(async () => {
			await console.console().setProviderKey("p", "sk-1");
		});
		expect(console.state().configStale).toBe(true);

		await act(async () => {
			await console.console().saveProvider({ id: "p", baseUrl: "https://x", api: "openai", models: [] });
		});
		await settle();
		expect(console.state().configStale).toBe(false);

		await act(async () => {
			await console.console().removeProvider("p");
		});
		expect(console.state().configStale).toBe(true);

		await act(async () => {
			await console.console().signOutProvider("p");
		});
		expect(console.state().configStale).toBe(true);
	});

	it("does not mark a save that the bridge refused", async () => {
		bridge.saveProvider.mockRejectedValueOnce(new Error("HTTP 500"));
		const console = await mount();
		await act(async () => {
			await expect(
				console.console().saveProvider({ id: "p", baseUrl: "https://x", api: "openai", models: [] }),
			).rejects.toThrow("HTTP 500");
		});
		expect(console.state().configStale).toBe(false);
	});
});

describe("applying it when the turn ends (#16)", () => {
	it("restarts pi once, repaints from it and clears the marker", async () => {
		const console = await mount();
		await act(async () => {
			await console.console().saveProvider({ id: "p", baseUrl: "https://x", api: "openai", models: [] });
		});

		// The reload answers with the workspace list of the restarted process.
		const reloaded = payload({
			workspaces: [{ cwd: CWD, name: "work", busy: false, running: true, sessions: [{ path: SESSION, busy: false, startedAt: 1 }] }],
		});
		bridge.reloadModels.mockImplementation(async () => reloaded);

		await settle();
		expect(bridge.reloadModels).toHaveBeenCalledTimes(1);
		expect(console.state().configStale).toBe(false);
		expect(console.state().workspaces).toEqual(reloaded.workspaces);
		expect(console.state().session?.sessionFile).toBe(SESSION);
	});

	it("reloads once when two settles arrive for the same turn", async () => {
		const console = await mount();
		await act(async () => {
			await console.console().saveProvider({ id: "p", baseUrl: "https://x", api: "openai", models: [] });
		});
		await act(async () => {
			console.emit({ type: "agent_settled", aborted: false });
			console.emit({ type: "agent_settled", aborted: false });
		});
		await console.frame();
		expect(bridge.reloadModels).toHaveBeenCalledTimes(1);
	});

	it("does nothing on a settle that has no config waiting", async () => {
		await mount();
		await settle();
		expect(bridge.reloadModels).not.toHaveBeenCalled();
	});

	it("keeps the marker when the restart fails, and says why", async () => {
		bridge.reloadModels.mockRejectedValue(new Error("HTTP 502"));
		const console = await mount();
		await act(async () => {
			await console.console().saveProvider({ id: "p", baseUrl: "https://x", api: "openai", models: [] });
		});

		await settle();
		expect(bridge.reloadModels).toHaveBeenCalledTimes(1);
		expect(console.state().configStale).toBe(true);
		expect(console.state().stopFeedback).toContain("配置未能重载");
	});

	it("clears the marker when the operator reloads by hand", async () => {
		const console = await mount();
		await act(async () => {
			await console.console().saveProvider({ id: "p", baseUrl: "https://x", api: "openai", models: [] });
		});
		await act(async () => {
			await console.console().reloadModels();
		});
		expect(bridge.reloadModels).toHaveBeenCalledTimes(1);
		expect(console.state().configStale).toBe(false);
	});
});

describe("a config change from another tab (#26)", () => {
	it("marks the change so an open panel refreshes, without claiming it is applied", async () => {
		const console = await mount();
		const before = Date.now();
		await act(async () => {
			console.emit({ type: "config_changed" });
		});
		expect(console.state().configChangedAt).toBeGreaterThanOrEqual(before);
		// Another tab's save is not this session's pending restart: the marker stays down.
		expect(console.state().configStale).toBe(false);
	});
});
