/**
 * The one rule the shared settings controls have to keep: a value pi has not reported is not
 * the same as "off". `switchStateText` is that rule, and the panes read it instead of writing
 * their own ternary.
 */

import { describe, expect, it } from "vitest";
import { switchStateText } from "../../web/src/features/settings/controls.tsx";

describe("switchStateText", () => {
	it("says 开 for a reported true", () => {
		expect(switchStateText(true)).toBe("开");
	});

	it("says 关 for a reported false", () => {
		expect(switchStateText(false)).toBe("关");
	});

	it("says 未告知 when pi has not answered", () => {
		expect(switchStateText(undefined)).toBe("未告知");
	});

	it("never claims 关 for an unknown state", () => {
		expect(switchStateText(undefined)).not.toBe("关");
	});
});
