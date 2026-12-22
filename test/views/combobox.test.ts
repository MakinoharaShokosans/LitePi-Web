/**
 * @vitest-environment jsdom
 *
 * The searchable single-select: a list a keyboard can drive, a filter that is not a guess, and
 * a free-form row only when the caller asked for one.
 *
 * The pick is a `click` and never a `mousedown` — a screen reader dispatches a click when it
 * activates an option, and a mousedown that committed would leave that reader with nothing.
 */

import { act, createElement, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Combobox, type ComboboxOption } from "../../web/src/primitives/forms/Combobox.tsx";
import { API_PRESETS } from "../../web/src/features/providers/draft.ts";
import { stubLayoutApis } from "../dom-stubs.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
stubLayoutApis();

const OPTIONS: ComboboxOption[] = [
	{ value: "anthropic", label: "Anthropic", meta: "ANTHROPIC_API_KEY", badge: "已配置", badgeState: "on" },
	{ value: "openai", label: "OpenAI", meta: "OPENAI_API_KEY" },
	{ value: "google", label: "Google", meta: "GOOGLE_API_KEY" },
	{ value: "groq", label: "Groq" },
	{ value: "mistral", label: "Mistral" },
	// A value whose label says something else: finding it by id is the only way in.
	{ value: "zhipu", label: "智谱 GLM" },
];

let root: ReturnType<typeof createRoot> | null = null;
let container: HTMLDivElement | null = null;
const changes: string[] = [];

function Harness({ allowCustom = false, disabled = false, maxRows }: {
	allowCustom?: boolean;
	disabled?: boolean;
	maxRows?: number;
}): ReturnType<typeof createElement> {
	const [value, setValue] = useState("");
	return createElement(Combobox, {
		value,
		options: OPTIONS,
		allowCustom,
		disabled,
		maxRows,
		ariaLabel: "供应商",
		onChange: (next: string) => {
			changes.push(next);
			setValue(next);
		},
	});
}

function ApiHarness(): ReturnType<typeof createElement> {
	const [value, setValue] = useState("openai-responses");
	return createElement(Combobox, {
		value,
		options: API_PRESETS.map((option) => ({ value: option, label: option })),
		onChange: setValue,
		ariaLabel: "API 请求格式",
		searchable: false,
		maxRows: API_PRESETS.length,
	});
}

async function mount(props: { allowCustom?: boolean; disabled?: boolean; maxRows?: number } = {}): Promise<void> {
	container = document.createElement("div");
	document.body.append(container);
	root = createRoot(container);
	await act(async () => {
		root?.render(createElement(Harness, props));
	});
	await settle();
}

async function settle(): Promise<void> {
	for (let round = 0; round < 2; round += 1) {
		await act(async () => {
			await Promise.resolve();
		});
	}
}

const input = (): HTMLInputElement => {
	const element = document.querySelector<HTMLInputElement>("input[role='combobox']");
	if (element === null) throw new Error("no combobox");
	return element;
};

const rows = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>("[role='option']")];

const labels = (): string[] => rows().map((row) => row.textContent ?? "");

const active = (): number => rows().findIndex((row) => row.getAttribute("data-active") === "true");

async function focus(): Promise<void> {
	await act(async () => {
		input().dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
		input().focus();
	});
	await settle();
}

async function type(value: string): Promise<void> {
	await act(async () => {
		const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
		setter?.call(input(), value);
		input().dispatchEvent(new Event("input", { bubbles: true }));
	});
	await settle();
}

async function key(name: string): Promise<void> {
	await act(async () => {
		input().dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true }));
	});
	await settle();
}

beforeEach(() => {
	changes.length = 0;
});

afterEach(() => {
	act(() => root?.unmount());
	root = null;
	container?.remove();
	container = null;
});

describe("opening and filtering", () => {
	it("shows the list when the field is focused", async () => {
		await mount();
		expect(rows()).toHaveLength(0);

		await focus();

		expect(rows()).toHaveLength(6);
		expect(input().getAttribute("aria-expanded")).toBe("true");
	});

	it("filters on the label and on the value, case-insensitively", async () => {
		await mount();
		await focus();
		await type("oo");

		// "Google" matches on its label, not on its value.
		expect(labels()).toHaveLength(1);
		expect(labels()[0]).toContain("Google");
	});

	it("finds an option by its id when the label says something else", async () => {
		await mount();
		await focus();
		await type("zhipu");

		// The id is what gets written; a reader who knows it must be able to type it.
		expect(labels()).toHaveLength(1);
		expect(labels()[0]).toContain("智谱 GLM");
	});

	it("says so when nothing matches", async () => {
		await mount();
		await focus();
		await type("zzz");

		expect(rows()).toHaveLength(0);
		expect(container?.textContent).toContain("没有匹配的供应商");
	});

	it("caps the list at the row count it was given", async () => {
		await mount({ maxRows: 2 });
		await focus();

		expect(rows()).toHaveLength(2);
	});

	it("shows the state word and the meta line of an option", async () => {
		await mount();
		await focus();

		expect(labels()[0]).toContain("ANTHROPIC_API_KEY");
		expect(labels()[0]).toContain("已配置");
	});
});

describe("the keyboard", () => {
	it("moves the active row and wraps around", async () => {
		await mount({ maxRows: 3 });
		await focus();
		expect(active()).toBe(0);

		await key("ArrowDown");
		expect(active()).toBe(1);

		await key("ArrowUp");
		await key("ArrowUp");
		// Up from the first row is the last one, not a dead key.
		expect(active()).toBe(2);
	});

	it("picks the active row on Enter and closes", async () => {
		await mount();
		await focus();
		await key("ArrowDown");
		await key("Enter");

		expect(changes).toEqual(["openai"]);
		expect(rows()).toHaveLength(0);
		expect(input().value).toBe("openai");
	});

	it("closes on Escape without committing anything", async () => {
		await mount();
		await focus();
		await type("gro");
		await key("Escape");

		expect(changes).toEqual([]);
		expect(rows()).toHaveLength(0);
		// The typed text was a search, not a value: the field goes back to what it had.
		expect(input().value).toBe("");
	});

	it("does not open on Enter when it is closed", async () => {
		await mount();
		await focus();
		await key("Escape");
		await key("Enter");

		expect(rows()).toHaveLength(0);
		expect(changes).toEqual([]);
	});
});

describe("picking with the mouse", () => {
	it("commits on click", async () => {
		await mount();
		await focus();
		await act(async () => {
			rows()[2]?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
		});
		await settle();

		expect(changes).toEqual(["google"]);
	});

	it("does not commit on mousedown, which would take the pick away from a screen reader", async () => {
		await mount();
		await focus();
		await act(async () => {
			rows()[2]?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
		});
		await settle();

		expect(changes).toEqual([]);
	});

	it("closes when the pointer goes down outside it", async () => {
		await mount();
		await focus();
		expect(rows()).toHaveLength(6);

		await act(async () => {
			document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
		});
		await settle();

		expect(rows()).toHaveLength(0);
		expect(changes).toEqual([]);
	});

	it("marks the committed option as selected", async () => {
		await mount();
		await focus();
		await act(async () => {
			rows()[1]?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
		});
		await settle();
		await focus();
		// The field now shows the committed value, which filters the list to one row: clear the
		// search so the marking can be read against the whole list.
		await type("");

		expect(rows()).toHaveLength(6);
		expect(rows()[1]?.getAttribute("aria-selected")).toBe("true");
		expect(rows()[0]?.getAttribute("aria-selected")).toBe("false");
	});
});

describe("a fixed-value format picker", () => {
	it("opens every API format without making the value editable", async () => {
		container = document.createElement("div");
		document.body.append(container);
		root = createRoot(container);
		await act(async () => root?.render(createElement(ApiHarness)));
		await settle();

		const input = document.querySelector<HTMLInputElement>("[aria-label='API 请求格式']");
		expect(input?.readOnly).toBe(true);
		expect(input?.value).toBe("openai-responses");
		await focus();
		expect(labels()).toEqual(API_PRESETS);
		await act(async () => rows().at(-1)?.dispatchEvent(new MouseEvent("click", { bubbles: true })));
		await settle();
		expect(input?.value).toBe("pi-messages");
		expect(rows()).toHaveLength(0);
	});
});

describe("a free-form value", () => {
	it("is offered as a row when the caller allows one", async () => {
		await mount({ allowCustom: true });
		await focus();
		await type("my-proxy");

		expect(labels()).toHaveLength(1);
		expect(labels()[0]).toContain("使用「my-proxy」");
	});

	it("commits the typed text, trimmed", async () => {
		await mount({ allowCustom: true });
		await focus();
		await type("  my-proxy  ");
		await act(async () => {
			rows()[0]?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
		});
		await settle();

		expect(changes).toEqual(["my-proxy"]);
	});

	it("is not offered when the typed text is already an option", async () => {
		await mount({ allowCustom: true });
		await focus();
		await type("groq");

		// One row, not two: the value is already in the list, so a "use「groq」" row would be
		// the same answer twice.
		expect(labels()).toHaveLength(1);
		expect(labels()[0]).toContain("Groq");
	});

	it("is not offered at all when the caller did not ask for it", async () => {
		await mount();
		await focus();
		await type("my-proxy");

		expect(rows()).toHaveLength(0);
	});
});

describe("a disabled field", () => {
	it("cannot be typed into", async () => {
		await mount({ disabled: true });

		expect(input().disabled).toBe(true);
	});
});
