// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { notifyCompletedTurn, requestDesktopNotificationPermission } from "../../web/src/state/store/desktop-notifications.ts";

describe("desktop completion notifications", () => {
	const original = globalThis.Notification;
	afterEach(() => {
		Object.defineProperty(globalThis, "Notification", { configurable: true, value: original });
		Object.defineProperty(document, "hidden", { configurable: true, value: false });
		vi.restoreAllMocks();
	});

	it("requests permission during a foreground user action only when undecided", () => {
		const requestPermission = vi.fn(() => Promise.resolve("granted" as NotificationPermission));
		class StubNotification { static permission: NotificationPermission = "default"; static requestPermission = requestPermission; }
		Object.defineProperty(globalThis, "Notification", { configurable: true, value: StubNotification });
		requestDesktopNotificationPermission();
		expect(requestPermission).toHaveBeenCalledOnce();
		StubNotification.permission = "denied";
		requestDesktopNotificationPermission();
		expect(requestPermission).toHaveBeenCalledOnce();
	});

	it("shows a completion only when hidden and granted", () => {
		const shown: unknown[][] = [];
		class StubNotification {
			static permission: NotificationPermission = "granted";
			constructor(...args: unknown[]) { shown.push(args); }
		}
		Object.defineProperty(globalThis, "Notification", { configurable: true, value: StubNotification });
		Object.defineProperty(document, "hidden", { configurable: true, value: true });
		notifyCompletedTurn("会话 A", "/work/a.jsonl");
		expect(shown).toEqual([["会话 A 对话已完成一轮", { body: "任务已完成", tag: "/work/a.jsonl" }]]);
		Object.defineProperty(document, "hidden", { configurable: true, value: false });
		notifyCompletedTurn("会话 A");
		expect(shown).toHaveLength(1);
	});
});
