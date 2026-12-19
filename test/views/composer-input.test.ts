/**
 * @vitest-environment jsdom
 *
 * The composer as a keyboard uses it: what Enter sends, what Shift+Enter leaves alone, what an
 * empty field does while a run is on, what a local command does instead of sending, and what
 * happens to a prompt the bridge refused.
 *
 * These are the rules a reader meets a hundred times a day, and every one of them has a way of
 * going wrong that looks like a hung console: a send that never leaves, a draft that is cleared
 * before the bridge accepted it, a stop that goes nowhere.
 */

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BootstrapPayload, PiEvent } from "../../web/src/api/types.ts";
import { ConsoleProvider, useConsole } from "../../web/src/state/console-store.tsx";
import { EngineeringComposer } from "../../web/src/features/stream/composer/EngineeringComposer.tsx";
import { stubLayoutApis } from "../dom-stubs.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
stubLayoutApis();

const CWD = "/work";
const SESSION = "/sessions/s1.jsonl";

const stats = {
	sessionId: "s1",
	userMessages: 0,
	assistantMessages: 0,
	toolCalls: 0,
	toolResults: 0,
	totalMessages: 0,
	tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
	cost: 0,
};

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

const bridge = vi.hoisted(() => ({
	mode: "bridge" as "bridge" | "demo",
	auth: vi.fn(async () => ({ required: false, authenticated: true })),
	bootstrap: vi.fn(),
	setWorkspace: vi.fn(),
	setSession: vi.fn(),
	prompt: vi.fn(),
	abort: vi.fn(),
	newSession: vi.fn(),
	compact: vi.fn(),
	files: vi.fn(),
	workspaces: vi.fn(async () => []),
	sessions: vi.fn(async () => []),
	preflight: vi.fn(async () => ({ checks: [], summary: { warn: 0, fixed: 0, checked: 0 }, durationMs: 0 })),
	liveState: vi.fn(),
	subscribe: vi.fn((_onEvent: (event: PiEvent, workspace?: string, session?: string) => void) => () => undefined),
}));

vi.mock("../../web/src/api/client.ts", () => ({ apiClient: bridge }));

let root: ReturnType<typeof createRoot> | null = null;
let container: HTMLDivElement | null = null;
let console_: ReturnType<typeof useConsole> | null = null;
let listeners: Array<(event: PiEvent, workspace?: string, session?: string) => void> = [];

function Probe(): null {
	console_ = useConsole();
	return null;
}

async function mount(initial: BootstrapPayload = payload()): Promise<void> {
	bridge.bootstrap.mockResolvedValue(initial);
	container = document.createElement("div");
	root = createRoot(container);
	await act(async () => {
		root?.render(createElement(ConsoleProvider, null, createElement(EngineeringComposer), createElement(Probe)));
	});
	await settle();
}

async function settle(): Promise<void> {
	for (let round = 0; round < 2; round += 1) {
		await act(async () => {
			await new Promise<void>((resolve) => window.setTimeout(resolve, 20));
		});
	}
}

const field = (): HTMLTextAreaElement => {
	const element = container?.querySelector<HTMLTextAreaElement>("textarea");
	if (element === null || element === undefined) throw new Error("no composer field");
	return element;
};

/** Types into a controlled field the way a keystroke does: through its own change handler. */
async function type(value: string): Promise<void> {
	await act(async () => {
		const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
		setter?.call(field(), value);
		field().dispatchEvent(new Event("input", { bubbles: true }));
	});
}

async function press(key: string, shiftKey = false): Promise<void> {
	await act(async () => {
		field().dispatchEvent(new KeyboardEvent("keydown", { key, shiftKey, bubbles: true, cancelable: true }));
	});
	await settle();
}

/** Hands the console a frame the way the bridge does. */
async function frame(event: PiEvent): Promise<void> {
	if (listeners.length === 0) throw new Error("the console is not subscribed");
	await act(async () => {
		for (const listener of listeners) listener(event, CWD, SESSION);
	});
	await settle();
}

const text = (): string => (container?.textContent ?? "").replace(/\s+/g, " ");

beforeEach(() => {
	// A send that was counted in one test must not be counted in the next.
	vi.clearAllMocks();
	listeners = [];
	bridge.subscribe.mockImplementation(
		(onEvent: (event: PiEvent, workspace?: string, session?: string) => void) => {
			listeners.push(onEvent);
			return () => {
				listeners = listeners.filter((listener) => listener !== onEvent);
			};
		},
	);
	bridge.prompt.mockResolvedValue(undefined);
	bridge.abort.mockResolvedValue(undefined);
	bridge.newSession.mockResolvedValue(payload());
	bridge.compact.mockResolvedValue(undefined);
	bridge.files.mockResolvedValue({ entries: [], root: CWD });
	bridge.liveState.mockResolvedValue({ stats });
});

afterEach(() => {
	act(() => root?.unmount());
	root = null;
	container = null;
	console_ = null;
});

describe("Enter", () => {
	it("sends the draft and empties the field", async () => {
		await mount();
		await type("你好");
		await press("Enter");

		// Empty attachments are left out of the request rather than sent as two empty arrays.
		expect(bridge.prompt).toHaveBeenCalledWith("你好", {});
		expect(field().value).toBe("");
	});

	it("trims what it sends", async () => {
		await mount();
		await type("  写个测试  ");
		await press("Enter");

		expect(bridge.prompt).toHaveBeenCalledWith("写个测试", {});
	});

	it("leaves the newline to Shift+Enter", async () => {
		await mount();
		await type("第一行");
		await press("Enter", true);

		// A newline in a multi-line prompt is the whole reason the field is a textarea.
		expect(bridge.prompt).not.toHaveBeenCalled();
		expect(field().value).toBe("第一行");
	});

	it("does nothing at all when the field is empty and nothing is running", async () => {
		await mount();
		await press("Enter");

		expect(bridge.prompt).not.toHaveBeenCalled();
		expect(bridge.abort).not.toHaveBeenCalled();
	});

	it("stops the run when the field is empty and a turn is on", async () => {
		await mount();
		await frame({ type: "agent_start" });
		await press("Enter");

		// Enter on an empty field is the stop button: the field is where the hands already are.
		expect(bridge.abort).toHaveBeenCalled();
		expect(bridge.prompt).not.toHaveBeenCalled();
	});
});

describe("while a turn is running", () => {
	it("queues the prompt instead of sending it into the turn", async () => {
		await mount();
		await frame({ type: "agent_start" });
		await type("接着做");
		await press("Enter");

		// A follow-up waits its turn; only a steer goes into the running one, and that is a choice.
		expect(bridge.prompt).not.toHaveBeenCalled();
		expect(console_?.state.localQueue.map((item) => item.text)).toEqual(["接着做"]);
		expect(text()).toContain("接着做");
	});
});

describe("a local command", () => {
	it("runs it from the list, without asking pi", async () => {
		await mount();
		await type("/clear");
		await press("Enter");

		// Enter with the `/` list open accepts the highlighted row: sending here would ask pi to
		// run a half-typed word, and a local command is answered by the console itself.
		expect(bridge.prompt).not.toHaveBeenCalled();
		expect(field().value).toBe("");
	});

	it("runs it when the list is closed, so a space is not a way to send it to pi", async () => {
		await mount();
		// The trailing space ends the token, so there is no list to accept: this is `submit`'s
		// own routing, which has to answer the same command.
		await type("/clear ");
		await press("Enter");

		expect(field().value).toBe("");
		expect(bridge.prompt).not.toHaveBeenCalled();
	});

	it("fills in a command pi owns instead of sending it half-typed", async () => {
		await mount(
			payload({ commands: [{ name: "review", description: "评审改动", source: "prompt" }] }),
		);
		await type("/review");
		await press("Enter");

		// pi's own command is not the console's to run: the row completes the draft so the
		// operator can add an argument, and the next Enter sends it.
		expect(bridge.prompt).not.toHaveBeenCalled();
		expect(field().value).toBe("/review ");
	});

	it("starts a session for /new", async () => {
		// A conversation that has been used: there is something to leave behind.
		await mount(
			payload({
				state: {
					sessionId: "s1",
					sessionFile: SESSION,
					thinkingLevel: "off",
					isStreaming: false,
					isCompacting: false,
					autoCompactionEnabled: true,
					messageCount: 4,
					pendingMessageCount: 0,
				},
				messages: [
					{ role: "user", content: "第一问", timestamp: 1 },
					{ role: "assistant", content: [{ type: "text", text: "答" }], timestamp: 2 },
				],
			}),
		);
		await type("/new");
		await press("Enter");

		expect(bridge.newSession).toHaveBeenCalled();
		expect(bridge.prompt).not.toHaveBeenCalled();
	});

	it("reuses the empty session on screen instead of starting a second one", async () => {
		await mount();
		await type("/new");
		await press("Enter");

		// An empty conversation with a process behind it *is* the new session: asking again
		// would leave a second empty file and a second pi on the same directory.
		expect(bridge.newSession).not.toHaveBeenCalled();
		expect(field().value).toBe("");
	});

	it("sends anything else that starts with a slash to pi", async () => {
		await mount();
		await type("/review");
		await press("Enter");

		// pi owns its own commands: a name this console does not answer is a prompt.
		expect(bridge.prompt).toHaveBeenCalledWith("/review", {});
	});
});

describe("a prompt the bridge refused", () => {
	it("puts the draft back", async () => {
		await mount();
		bridge.prompt.mockRejectedValueOnce(new Error("bridge 没有接住这条消息"));
		await type("别丢了我");
		await press("Enter");

		// Losing a prompt to a failed send is the one failure the operator cannot undo by hand.
		expect(console_?.state.draft).toBe("别丢了我");
		expect(field().value).toBe("别丢了我");
	});
});

describe("how the thinking is shown", () => {
	/**
	 * The one trigger whose face starts with 思考; the toolbar's other two say MODEL and THINK,
	 * and below 700px a dropdown loses its prefix — which is why this label carries its own noun.
	 */
	const trigger = (): HTMLButtonElement => {
		const found = [...(container?.querySelectorAll<HTMLButtonElement>("button") ?? [])].find((button) =>
			button.textContent?.startsWith("思考"),
		);
		if (found === undefined) throw new Error("no thinking-display trigger in the composer");
		return found;
	};

	it("sits in the composer toolbar, already folded", async () => {
		await mount();

		// A reading preference, so it is available on a stopped session too — nothing here is
		// a call into pi.
		expect(trigger().textContent).toContain("思考折叠");
	});

	it("changes what the transcript does with a 思考 block", async () => {
		await mount();
		await act(async () => {
			trigger().click();
		});

		const option = [...(container?.querySelectorAll<HTMLElement>("[role='option']") ?? [])].find(
			(candidate) => candidate.textContent === "思考展开",
		);
		if (option === undefined) throw new Error("the menu did not open");
		await act(async () => {
			option.click();
		});

		expect(console_?.state.thinkingDisplay).toBe("expanded");
		expect(trigger().textContent).toContain("思考展开");
	});
});

describe("the card", () => {
	it("holds the status band inside it, above the field", async () => {
		await mount();

		const card = container?.querySelector<HTMLElement>("[class*='_box_']");
		if (card === null || card === undefined) throw new Error("no card");
		const band = card.querySelector<HTMLElement>("[class*='_bar_']");
		if (band === null) throw new Error("the status band is not in the card");

		// Document order is what "above" means to a reader and to a screen reader.
		expect(band.compareDocumentPosition(field()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
	});

	it("spells the three keys out as keys, not as a sentence", async () => {
		await mount();

		const keys = [...(container?.querySelectorAll<HTMLElement>("kbd") ?? [])].map((element) => element.textContent);
		expect(keys).toEqual(["Enter", "Shift+Enter", "Shift+Tab"]);
	});
});
