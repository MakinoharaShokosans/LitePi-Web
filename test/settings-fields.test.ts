/**
 * @vitest-environment jsdom
 *
 * The settings dialog's reusable controls: one row, one control per field kind.
 *
 * Every assertion goes through what a reader or a screen reader can see — role, aria-checked,
 * aria-invalid, value — because the row's layout belongs to the dialog shell and the class
 * names are not part of this contract.
 */

import { act, createElement, useState, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SettingField } from "../web/src/api/types.ts";
import {
	describeDefault,
	FieldInput,
	FieldRow,
	formatList,
	parseList,
} from "../web/src/features/settings/fields.tsx";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** A descriptor of the given kind, with only the parts a case cares about spelled out. */
function field(overrides: Partial<SettingField> & Pick<SettingField, "kind">): SettingField {
	return { path: "retry.maxRetries", group: "model", label: "最大重试次数", ...overrides };
}

/** A field whose value lives in the test, the way the dialog owns the snapshot. */
function Controlled({
	descriptor,
	initial,
	disabled,
	onValue,
}: {
	descriptor: SettingField;
	initial: unknown;
	disabled?: boolean;
	onValue?: (value: unknown) => void;
}) {
	const [value, setValue] = useState<unknown>(initial);
	return createElement(FieldInput, {
		field: descriptor,
		value,
		disabled,
		onChange: (next: unknown) => {
			onValue?.(next);
			setValue(next);
		},
	});
}

let mounted: { host: HTMLDivElement; root: Root } | null = null;

function mount(element: ReactElement): HTMLDivElement {
	const host = document.createElement("div");
	document.body.append(host);
	const root = createRoot(host);
	act(() => root.render(element));
	mounted = { host, root };
	return host;
}

function query(host: HTMLElement, selector: string): HTMLElement {
	const element = host.querySelector<HTMLElement>(selector);
	if (element === null) throw new Error(`${selector} did not paint`);
	return element;
}

function click(element: Element): void {
	act(() => {
		element.dispatchEvent(new MouseEvent("click", { bubbles: true }));
	});
}

/**
 * React keeps its own copy of an input's value, so typing has to go through the native
 * setter for the change to reach `onChange`.
 */
function type(element: HTMLInputElement | HTMLTextAreaElement, text: string): void {
	const prototype =
		element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
	const setter = Object.getOwnPropertyDescriptor(prototype, "value")?.set;
	act(() => {
		setter?.call(element, text);
		element.dispatchEvent(new Event("input", { bubbles: true }));
	});
}

function text(host: HTMLElement): string {
	return host.textContent ?? "";
}

/** `children` is required on the row, so it is passed as a prop rather than a third argument. */
function row(
	props: { field: SettingField; dirty?: boolean; disabled?: boolean },
	control: ReactElement,
): ReactElement {
	return createElement(FieldRow, { ...props, children: control });
}

afterEach(() => {
	if (mounted !== null) {
		act(() => mounted?.root.unmount());
		mounted.host.remove();
		mounted = null;
	}
	vi.restoreAllMocks();
	document.body.innerHTML = "";
});

describe("the boolean switch", () => {
	it("turns on from off and says so", () => {
		const onValue = vi.fn();
		const host = mount(
			createElement(Controlled, {
				descriptor: field({ kind: "boolean", path: "autoCompact", label: "自动压缩" }),
				initial: false,
				onValue,
			}),
		);
		const toggle = query(host, '[role="switch"]');
		expect(toggle.getAttribute("aria-checked")).toBe("false");

		click(toggle);

		expect(onValue).toHaveBeenCalledWith(true);
		expect(toggle.getAttribute("aria-checked")).toBe("true");
	});

	it("turns off from on and says so", () => {
		const onValue = vi.fn();
		const host = mount(
			createElement(Controlled, {
				descriptor: field({ kind: "boolean", path: "autoCompact", label: "自动压缩" }),
				initial: true,
				onValue,
			}),
		);
		const toggle = query(host, '[role="switch"]');
		expect(toggle.getAttribute("aria-checked")).toBe("true");

		click(toggle);

		expect(onValue).toHaveBeenCalledWith(false);
		expect(toggle.getAttribute("aria-checked")).toBe("false");
	});
});

describe("the number field", () => {
	it("ignores text that is not a number and marks the control invalid", () => {
		const onValue = vi.fn();
		const host = mount(
			createElement(Controlled, {
				descriptor: field({ kind: "number" }),
				initial: 3,
				onValue,
			}),
		);
		const input = query(host, "input");
		type(input as HTMLInputElement, "abc");

		expect(onValue).not.toHaveBeenCalled();
		expect(input.getAttribute("aria-invalid")).toBe("true");
		expect(text(host)).toContain("要填一个数字");
		// The text the user typed stays, so it can be corrected instead of retyped.
		expect((input as HTMLInputElement).value).toBe("abc");
	});

	it("reports a finite number and clears the invalid state", () => {
		const onValue = vi.fn();
		const host = mount(
			createElement(Controlled, {
				descriptor: field({ kind: "number" }),
				initial: 3,
				onValue,
			}),
		);
		const input = query(host, "input");
		type(input as HTMLInputElement, "12");

		expect(onValue).toHaveBeenCalledTimes(1);
		expect(onValue).toHaveBeenCalledWith(12);
		expect(input.getAttribute("aria-invalid")).toBeNull();
	});

	it("keeps a number below the minimum invalid too", () => {
		const onValue = vi.fn();
		const host = mount(
			createElement(Controlled, {
				descriptor: field({ kind: "number", path: "retry.delayMs", min: 100 }),
				initial: 250,
				onValue,
			}),
		);
		const input = query(host, "input");
		type(input as HTMLInputElement, "20");

		expect(onValue).not.toHaveBeenCalled();
		expect(input.getAttribute("aria-invalid")).toBe("true");
		expect(text(host)).toContain("不能小于 100");
	});

	it("keeps an out-of-range number in the box but reports it invalid", () => {
		const onValue = vi.fn();
		const host = mount(
			createElement(Controlled, {
				descriptor: field({ kind: "number", min: 1, max: 8 }),
				initial: 4,
				onValue,
			}),
		);
		const input = query(host, "input");
		type(input as HTMLInputElement, "99");

		expect(onValue).not.toHaveBeenCalled();
		expect(input.getAttribute("aria-invalid")).toBe("true");
		expect(text(host)).toContain("不能大于 8");
		expect((input as HTMLInputElement).value).toBe("99");
	});
});

describe("the enum control", () => {
	it("draws one button per option up to four and reports the picked value", () => {
		const onValue = vi.fn();
		const descriptor = field({
			kind: "enum",
			path: "thinking",
			label: "思考强度",
			options: ["low", "middle", "high"],
		});
		const host = mount(createElement(Controlled, { descriptor, initial: "low", onValue }));
		const buttons = host.querySelectorAll("button");
		expect(buttons).toHaveLength(3);
		expect(Array.from(buttons).map((button) => button.textContent)).toEqual(["low", "middle", "high"]);
		expect(buttons[0]?.getAttribute("aria-pressed")).toBe("true");

		click(buttons[1] as HTMLButtonElement);

		expect(onValue).toHaveBeenCalledWith("middle");
		expect(buttons[1]?.getAttribute("aria-pressed")).toBe("true");
		expect(buttons[0]?.getAttribute("aria-pressed")).toBe("false");
	});

	it("keeps four options as segments", () => {
		const host = mount(
			createElement(Controlled, {
				descriptor: field({
					kind: "enum",
					path: "thinking",
					label: "思考强度",
					options: ["off", "low", "middle", "high"],
				}),
				initial: "off",
			}),
		);

		expect(host.querySelectorAll("button")).toHaveLength(4);
		expect(host.querySelector('[role="combobox"]')).toBeNull();
	});

	it("switches to a combobox past four options", () => {
		const host = mount(
			createElement(Controlled, {
				descriptor: field({
					kind: "enum",
					path: "model.name",
					label: "模型",
					options: ["a", "b", "c", "d", "e"],
				}),
				initial: "a",
			}),
		);

		expect(host.querySelectorAll("button")).toHaveLength(0);
		const combobox = query(host, '[role="combobox"]');
		expect(combobox).toBeInstanceOf(HTMLInputElement);
		expect(combobox.getAttribute("aria-label")).toBe("模型");
		// The same options, so the list has something to search.
		expect(combobox.getAttribute("aria-expanded")).toBe("false");
	});
});

describe("the list control", () => {
	it("shows one entry per line", () => {
		const host = mount(
			createElement(Controlled, {
				descriptor: field({ kind: "string-list", path: "trustedTools", label: "受信任的工具" }),
				initial: ["read", "grep"],
			}),
		);
		const area = query(host, "textarea");
		expect((area as HTMLTextAreaElement).value).toBe("read\ngrep");
	});

	it("reports trimmed entries and drops blank lines as they are typed", () => {
		const onValue = vi.fn();
		const host = mount(
			createElement(Controlled, {
				descriptor: field({ kind: "string-list", path: "trustedTools", label: "受信任的工具" }),
				initial: [],
				onValue,
			}),
		);
		type(query(host, "textarea") as HTMLTextAreaElement, "  read \n\n grep \n");

		expect(onValue).toHaveBeenLastCalledWith(["read", "grep"]);
	});

	it("round-trips through parseList and formatList", () => {
		const typed = "  read \n\n\tgrep\n\n";
		const entries = parseList(typed);

		expect(entries).toEqual(["read", "grep"]);
		expect(formatList(entries)).toBe("read\ngrep");
		// The textarea's own text is not normalized under the cursor, so a blank line survives
		// until the field is handed a different list.
		expect(formatList(parseList(formatList(entries)))).toBe("read\ngrep");
	});

	it("reads an empty string as no entries and a non-list as empty text", () => {
		expect(parseList("")).toEqual([]);
		expect(parseList(" \n \n")).toEqual([]);
		expect(formatList(undefined)).toBe("");
		expect(formatList(null)).toBe("");
		expect(formatList("read")).toBe("");
	});
});

describe("a disabled control", () => {
	it("calls nothing for a switch, a segment or a text box", () => {
		const onValue = vi.fn();
		const host = mount(
			createElement("div", null,
				createElement(FieldInput, {
					field: field({ kind: "boolean", path: "autoCompact", label: "自动压缩" }),
					value: true,
					disabled: true,
					onChange: onValue,
				}),
				createElement(FieldInput, {
					field: field({ kind: "enum", path: "thinking", label: "思考强度", options: ["low", "high"] }),
					value: "low",
					disabled: true,
					onChange: onValue,
				}),
				createElement(FieldInput, {
					field: field({ kind: "number", path: "retry.maxRetries" }),
					value: 3,
					disabled: true,
					onChange: onValue,
				}),
				createElement(FieldInput, {
					field: field({ kind: "string-list", path: "trustedTools", label: "受信任的工具" }),
					value: ["read"],
					disabled: true,
					onChange: onValue,
				}),
			),
		);

		click(query(host, '[role="switch"]'));
		for (const button of Array.from(host.querySelectorAll("[aria-pressed]"))) click(button);
		expect(onValue).not.toHaveBeenCalled();

		// A browser never delivers typing to a disabled box, so the contract is the attribute.
		expect((query(host, "input:not([role])") as HTMLInputElement).disabled).toBe(true);
		expect((query(host, "textarea") as HTMLTextAreaElement).disabled).toBe(true);
	});
});

describe("a field row", () => {
	it("reads the label, the hint and the control in one place", () => {
		const descriptor = field({
			kind: "number",
			path: "retry.maxRetries",
			label: "最大重试次数",
			hint: "一次请求连续失败后放弃的次数",
		});
		const host = mount(
			row(
				{ field: descriptor },
				createElement(FieldInput, { field: descriptor, value: 3, onChange: () => undefined }),
			),
		);

		expect(text(host)).toContain("最大重试次数");
		expect(text(host)).toContain("一次请求连续失败后放弃的次数");
		// The label points at the control FieldInput painted, so clicking it lands there.
		const label = query(host, "label");
		expect(label.getAttribute("for")).toBe(query(host, "input").id);
		expect(label.id.length).toBeGreaterThan(0);
	});

	it("marks a row with unsaved changes and leaves a clean row plain", () => {
		const descriptor = field({ kind: "boolean", path: "autoCompact", label: "自动压缩" });
		const dirty = mount(
			row(
				{ field: descriptor, dirty: true },
				createElement(FieldInput, { field: descriptor, value: true, onChange: () => undefined }),
			),
		);
		expect(dirty.querySelector('[data-dirty="true"]')).not.toBeNull();
		expect(text(dirty)).toContain("未保存");

		const clean = mount(
			row(
				{ field: descriptor },
				createElement(FieldInput, { field: descriptor, value: true, onChange: () => undefined }),
			),
		);
		expect(clean.querySelector('[data-dirty="false"]')).not.toBeNull();
		expect(text(clean)).not.toContain("未保存");
	});

	it("marks a row pi would ignore here", () => {
		const descriptor = field({ kind: "string", path: "shell.path", label: "shell 路径" });
		const host = mount(
			row(
				{ field: descriptor, disabled: true },
				createElement(FieldInput, {
					field: descriptor,
					value: "/bin/zsh",
					disabled: true,
					onChange: () => undefined,
				}),
			),
		);
		expect(host.querySelector('[data-disabled="true"]')).not.toBeNull();
		expect((query(host, "input") as HTMLInputElement).value).toBe("/bin/zsh");
	});
});

describe("describeDefault", () => {
	it("is null when the descriptor declares none", () => {
		expect(describeDefault(field({ kind: "string", path: "shell.path" }))).toBeNull();
	});

	it("words a boolean, a number, a list and an empty string", () => {
		expect(describeDefault(field({ kind: "boolean", default: false }))).toBe("关");
		expect(describeDefault(field({ kind: "boolean", default: true }))).toBe("开");
		expect(describeDefault(field({ kind: "number", default: 12 }))).toBe("12");
		expect(describeDefault(field({ kind: "string-list", default: ["read", "grep"] }))).toBe("read、grep");
		expect(describeDefault(field({ kind: "string", default: "" }))).toBe("（空）");
	});
});
