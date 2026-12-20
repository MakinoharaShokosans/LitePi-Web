/**
 * @vitest-environment jsdom
 *
 * 默认模型: the half of API 端点 that writes `settings.json`.
 *
 * Three rules make this safe to hand to a reader: only the leaves that changed are written,
 * changing the provider clears the model (a provider/model pair from two different providers
 * does not exist), and a value already in the file is still shown when the running bridge does
 * not offer it — a select whose value has no option would silently display the first one.
 */

import { act, createElement, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ModelChoice, ProviderSnapshot, SettingsSnapshot } from "../../web/src/api/types.ts";
import { EndpointsPane } from "../../web/src/features/settings/panes/EndpointsPane.tsx";
import { stubLayoutApis } from "../dom-stubs.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
stubLayoutApis();

// The provider half has its own tests; this file is about the three leaves beside it.
vi.mock("../../web/src/features/providers/ProvidersPanel.tsx", () => ({
	ProvidersPanel: ({ onSnapshotChange }: { onSnapshotChange?: (snapshot: ProviderSnapshot) => void }) => {
		useEffect(() => {
			onSnapshotChange?.({
				modelsFile: "/home/.pi/models.json",
				authFile: "/home/.pi/auth.json",
				providers: [],
				catalog: [],
			});
		}, [onSnapshotChange]);
		return null;
	},
}));

const models: ModelChoice[] = [
	{ provider: "anthropic", id: "claude-opus", name: "Opus", api: "messages", contextWindow: 200_000, reasoning: true },
	{ provider: "anthropic", id: "claude-haiku", name: "Haiku", api: "messages", contextWindow: 200_000, reasoning: false },
	{ provider: "openai", id: "gpt-5", name: "GPT-5", api: "responses", contextWindow: 400_000, reasoning: true },
];

function snapshot(values: Record<string, unknown> = {}, overrides: Partial<SettingsSnapshot> = {}): SettingsSnapshot {
	return {
		scope: "agent",
		path: "/home/.pi/settings.json",
		exists: true,
		values,
		unknownKeys: [],
		problems: [],
		fields: [],
		schemaUrl: "",
		...overrides,
	};
}

const console_ = vi.hoisted(() => ({
	state: {
		models: [] as unknown[],
		thinkingLevels: [] as string[],
	},
	settings: vi.fn(),
	saveSettings: vi.fn(),
}));

vi.mock("../../web/src/state/console-store.tsx", () => ({ useConsole: () => console_ }));

let root: ReturnType<typeof createRoot> | null = null;
let container: HTMLDivElement | null = null;

async function mount(): Promise<void> {
	container = document.createElement("div");
	document.body.append(container);
	root = createRoot(container);
	await act(async () => {
		root?.render(createElement(EndpointsPane));
	});
	await settle();
}

async function settle(): Promise<void> {
	for (let round = 0; round < 3; round += 1) {
		await act(async () => {
			await Promise.resolve();
		});
	}
}

const combobox = (label: string): HTMLInputElement => {
	const element = document.querySelector<HTMLInputElement>(`input[role='combobox'][aria-label='${label}']`);
	if (element === null) throw new Error(`no combobox named ${label}`);
	return element;
};

async function choose(label: string, value: string): Promise<void> {
	await act(async () => {
		combobox(label).focus();
	});
	await settle();
	const option = [...document.querySelectorAll<HTMLElement>("[role='option']")].find((row) => {
		const text = row.textContent ?? "";
		return text.includes(value) || text.includes(value.split("/").at(-1) ?? value);
	});
	if (option === undefined) throw new Error(`no option containing ${value}`);
	await act(async () => option.click());
	await settle();
}

const options = (label: string): string[] => {
	const input = combobox(label);
	act(() => input.focus());
	return [...document.querySelectorAll("[role='option']")].map((option) => option.textContent ?? "");
};

const text = (): string => (container?.textContent ?? "").replace(/\s+/g, " ");

const save = (): HTMLButtonElement | null =>
	document.querySelector<HTMLButtonElement>("button[aria-label='保存']");

async function clickSave(): Promise<void> {
	const button = save();
	if (button === null) throw new Error("no save button");
	await act(async () => {
		button.dispatchEvent(new MouseEvent("click", { bubbles: true }));
	});
	await settle();
}

beforeEach(() => {
	vi.clearAllMocks();
	console_.state.models = models;
	console_.state.thinkingLevels = ["off", "medium", "high"];
	console_.settings.mockResolvedValue(snapshot());
	console_.saveSettings.mockImplementation(async (_scope: string, patch: Record<string, unknown>) =>
		snapshot(patch as Record<string, unknown>),
	);
});

afterEach(() => {
	act(() => root?.unmount());
	root = null;
	container?.remove();
	container = null;
});

describe("what it reads", () => {
	it("shows the three stored leaves", async () => {
		console_.settings.mockResolvedValue(
			snapshot({ defaultProvider: "openai", defaultModel: "gpt-5", defaultThinkingLevel: "high" }),
		);
		await mount();

		expect(combobox("默认模型").value).toBe("openai / GPT-5");
		expect(combobox("默认思考级别").value).toBe("high");
		// No changes means no save actions are rendered.
		expect(save()).toBeNull();
	});

	it("says which file it writes", async () => {
		await mount();

		expect(text()).toContain("/home/.pi/models.json");
		expect(text()).toContain("/home/.pi/auth.json");
	});

	it("lists the models of the chosen provider only", async () => {
		await mount();
		await choose("默认模型", "anthropic/claude-opus");

		expect(options("默认模型").filter((row) => row.includes("GPT-5"))).toHaveLength(1);
	});

	it("still shows a stored value the bridge does not offer", async () => {
		console_.settings.mockResolvedValue(snapshot({ defaultProvider: "groq", defaultModel: "llama-9" }));
		await mount();

		// A select whose value has no matching option displays the first one, which would say
		// "unset" about a file that says otherwise.
		expect(combobox("默认模型").value).toBe("groq/llama-9（当前列表里没有）");
		expect(options("默认模型")).toContain("groq/llama-9（当前列表里没有）");
	});

	it("reports a file it could not read", async () => {
		console_.settings.mockRejectedValue(new Error("EACCES: permission denied"));
		await mount();

		expect(text()).toContain("EACCES: permission denied");
	});
});

describe("what it writes", () => {
	it("writes only the leaf that changed", async () => {
		console_.settings.mockResolvedValue(
			snapshot({ defaultProvider: "anthropic", defaultModel: "claude-opus", defaultThinkingLevel: "medium" }),
		);
		await mount();

		await choose("默认思考级别", "high");
		await clickSave();

		// The other two leaves are somebody else's business, and rewriting them would undo a
		// hand edit the reader made while the dialog was open.
		expect(console_.saveSettings).toHaveBeenCalledWith("agent", { defaultThinkingLevel: "high" });
	});

	it("clears the model when the provider changes", async () => {
		console_.settings.mockResolvedValue(
			snapshot({ defaultProvider: "anthropic", defaultModel: "claude-opus" }),
		);
		await mount();

		await choose("默认模型", "openai/gpt-5");
		await clickSave();
		expect(console_.saveSettings).toHaveBeenCalledWith("agent", {
			defaultProvider: "openai",
			defaultModel: "gpt-5",
		});
	});

	it("says the write lands on the next pi start", async () => {
		await mount();
		await choose("默认模型", "openai/gpt-5");
		await clickSave();

		expect(text()).toContain("pi 下次启动时生效");
		// The save action disappears once the write has completed.
		expect(save()).toBeNull();
	});

	it("keeps the draft when the write is refused", async () => {
		console_.saveSettings.mockRejectedValue(new Error("settings.json 不是合法 JSON"));
		await mount();
		await choose("默认模型", "openai/gpt-5");
		await clickSave();

		expect(text()).toContain("settings.json 不是合法 JSON");
		expect(combobox("默认模型").value).toBe("openai / GPT-5");
		// Still dirty, so the button offers the same write again rather than claiming success.
		expect(save()?.getAttribute("data-state")).toBe("dirty");
	});

	it("writes nothing when nothing changed", async () => {
		await mount();
		await choose("默认模型", "openai/gpt-5");
		await choose("默认模型", "");

		expect(save()).toBeNull();
		expect(console_.saveSettings).not.toHaveBeenCalled();
	});

	it("drops the draft when it is abandoned", async () => {
		await mount();
		await choose("默认模型", "openai/gpt-5");
		expect(save()).not.toBeNull();
		await act(async () => {
			const discard = [...document.querySelectorAll("button")].find((button) => button.textContent === "放弃改动");
			discard?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
		});
		await settle();

		expect(combobox("默认模型").value).toBe("（不指定）");
		expect(save()).toBeNull();
	});
});

describe("visible states", () => {
	it("omits the disk-equality status message", async () => {
		await mount();
		expect(text()).not.toContain("与磁盘一致");
	});

	it("shows save actions only while defaults have unsaved changes", async () => {
		await mount();
		await choose("默认模型", "openai/gpt-5");
		expect(save()).not.toBeNull();
		expect(text()).not.toContain("默认模型有未保存的改动");
	});

	it("still reports values pi does not accept", async () => {
		console_.settings.mockResolvedValue(snapshot({}, { problems: ["defaultModel: 未知的模型"] }));
		await mount();

		expect(text()).toContain("文件里有 pi 不接受的值");
	});
});
