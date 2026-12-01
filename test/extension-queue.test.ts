/**
 * Which extension request the console draws, and when a dialog gives up on its own.
 *
 * pi-subagents asks "switch sessions?" with a sixty-second timeout in RPC mode and resolves the
 * default itself, writing no event back — so a console that drew the dialog and kept it would sit
 * there over a turn pi had already moved past.
 */

import { describe, expect, it } from "vitest";
import type { ExtensionRequest } from "../web/src/api/types.ts";
import { expiryOf, nextRequest } from "../web/src/features/extension/queue.ts";

const confirm: ExtensionRequest = { id: "c1", method: "confirm", title: "Proceed?", message: "rm -rf" };
const notify: ExtensionRequest = { id: "n1", method: "notify", message: "搜索完成", notifyType: "info" };
const select: ExtensionRequest = {
	id: "s1",
	method: "select",
	title: "switch sessions?",
	options: ["Stay here", "Take over", "Leave"],
};

describe("the request to draw", () => {
	it("draws the only request there is", () => {
		expect(nextRequest([confirm])).toBe(confirm);
	});

	it("draws nothing when nothing is waiting", () => {
		expect(nextRequest([])).toBeNull();
	});

	it("puts a dialog in front of a toast that arrived first", () => {
		// A turn blocked on confirm looks exactly like a frozen turn: the toast keeps its place
		// in the queue, but it is not the thing on screen while pi waits for an answer.
		expect(nextRequest([notify, confirm])).toBe(confirm);
		expect(nextRequest([notify])).toBe(notify);
	});

	it("keeps the order of two dialogs, so the older question is answered first", () => {
		expect(nextRequest([select, confirm])).toBe(select);
	});
});

describe("when a dialog gives up", () => {
	it("gives up after the timeout pi was given", () => {
		expect(expiryOf({ ...select, timeout: 60_000 })).toBe(60_000);
	});

	it("waits forever when no timeout was set", () => {
		expect(expiryOf(confirm)).toBeNull();
		expect(expiryOf(notify)).toBeNull();
	});

	it("treats a zero or negative timeout as no timer", () => {
		// pi checks `opts.timeout` for truthiness, so zero means "no timer" on both sides.
		expect(expiryOf({ ...confirm, timeout: 0 })).toBeNull();
		expect(expiryOf({ ...confirm, timeout: -1 })).toBeNull();
	});
});
