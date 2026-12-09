/**
 * @vitest-environment jsdom
 *
 * 账户: whether this address is protected, and the one button that ends the browser's session.
 *
 * A console that hides "no password" is worse than one that says it: this pane is the only
 * place a reader can find out that a bridge on a wildcard address is open to whoever can reach
 * the port. The three states are tested as states, not as strings that happen to be on screen.
 */

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AccountSection } from "../../web/src/features/settings/AccountSection.tsx";
import { stubLayoutApis } from "../dom-stubs.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
stubLayoutApis();

const console_ = vi.hoisted(() => ({
	state: { auth: { required: false, authenticated: false } },
	logout: vi.fn(async () => undefined),
}));

vi.mock("../../web/src/state/console-store.tsx", () => ({ useConsole: () => console_ }));

let root: ReturnType<typeof createRoot> | null = null;
let container: HTMLDivElement | null = null;

async function mount(): Promise<void> {
	container = document.createElement("div");
	document.body.append(container);
	root = createRoot(container);
	await act(async () => {
		root?.render(createElement(AccountSection));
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

const text = (): string => (container?.textContent ?? "").replace(/\s+/g, " ");

const logoutButton = (): HTMLButtonElement | undefined =>
	[...document.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent === "退出登录");

const badge = (): string => document.querySelector("[data-state]")?.getAttribute("data-state") ?? "";

beforeEach(() => {
	vi.clearAllMocks();
	console_.state.auth = { required: false, authenticated: false };
});

afterEach(() => {
	act(() => root?.unmount());
	root = null;
	container?.remove();
	container = null;
});

describe("a bridge with no password", () => {
	it("says anyone can open the address, and does not offer to log out", async () => {
		await mount();

		expect(text()).toContain("任何人都能打开这个地址");
		expect(text()).toContain("未启用");
		// The badge is amber here: this is the state worth noticing.
		expect(badge()).toBe("caution");
		expect(logoutButton()).toBeUndefined();
	});

	it("says what to do about it", async () => {
		await mount();
		expect(text()).toContain("只应绑定在本机或可信网络里");
	});
});

describe("a bridge with a password", () => {
	it("says this browser is logged in and offers the way out", async () => {
		console_.state.auth = { required: true, authenticated: true };
		await mount();

		expect(text()).toContain("这个浏览器已登录");
		expect(text()).toContain("已启用");
		expect(badge()).toBe("trusted");

		await act(async () => {
			logoutButton()?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
		});
		await settle();

		expect(console_.logout).toHaveBeenCalledTimes(1);
	});

	it("says the browser is not logged in, without a way out of a session it does not have", async () => {
		console_.state.auth = { required: true, authenticated: false };
		await mount();

		expect(text()).toContain("这个浏览器未登录");
		expect(logoutButton()).toBeUndefined();
	});

	it("names where the password comes from", async () => {
		console_.state.auth = { required: true, authenticated: true };
		await mount();

		expect(text()).toContain("LITEPI_PASSWORD");
	});
});

describe("the address", () => {
	it("shows the origin the reader actually typed", async () => {
		await mount();

		expect(text()).toContain(window.location.origin);
	});
});
