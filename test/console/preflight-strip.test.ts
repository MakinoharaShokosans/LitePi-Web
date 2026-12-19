/**
 * What 忽略 means, and when it stops meaning it.
 *
 * The strip has a dismiss control because it is a report about the machine, not a dialog: an
 * operator who has read it should not be asked to read it again on every repaint. The cost of
 * that is a flag that outlives the report it was set for, and a later `error` — a `pi` binary
 * that stopped answering, a cookie secret repaired under them — arriving behind a strip the
 * tab will not draw again. These cases pin the two ways the flag comes back.
 */

import { describe, expect, it } from "vitest";
import type { PreflightLevel, PreflightReport } from "../../web/src/api/types.ts";
import { initialState, type ConsoleState } from "../../web/src/state/model/types.ts";
import { consoleReducer } from "../../web/src/state/transcript/reducer.ts";

/** One line of a report; the console's contract view names the list, not the row. */
type Check = PreflightReport["checks"][number];

function check(id: string, level: PreflightLevel): Check {
	return { id, level, title: `${id} says ${level}` };
}

function report(...checks: Check[]): PreflightReport {
	return {
		ok: !checks.some((candidate) => candidate.level === "error"),
		ranAt: "2026-01-01T00:00:00.000Z",
		durationMs: 4,
		checks,
		changes: [],
		unmounted: [],
	};
}

/** A tab that has read one report and closed the strip. */
function dismissed(): ConsoleState {
	return { ...initialState, preflight: report(check("pi.binary", "ok")), preflightDismissed: true };
}

describe("a report that has an error", () => {
	it("comes back even though the strip was dismissed", () => {
		const next = consoleReducer(dismissed(), {
			type: "set_preflight",
			report: report(check("pi.binary", "ok"), check("agent.dir", "error")),
		});

		expect(next.preflightDismissed).toBe(false);
		expect(next.preflight?.checks.map((entry) => entry.level)).toEqual(["ok", "error"]);
	});

	it("is the error that reopens it, not the count of things said", () => {
		const next = consoleReducer(dismissed(), {
			type: "set_preflight",
			report: report(check("disk.space", "warn"), check("state.file", "info")),
		});

		// A warning is worth a line and not worth overriding a decision the operator made.
		expect(next.preflightDismissed).toBe(true);
		expect(next.preflight?.checks).toHaveLength(2);
	});
});

describe("a re-check the operator asked for", () => {
	it("reopens the strip even when the machine is clean", () => {
		const next = consoleReducer(dismissed(), {
			type: "set_preflight",
			report: report(check("pi.binary", "ok")),
			refresh: true,
		});

		expect(next.preflightDismissed).toBe(false);
	});

	it("is what the strip's own button sends, and a repaint's check is not", () => {
		// The same clean report, twice: only the one that carries the flag opens the strip.
		const repaint = consoleReducer(dismissed(), { type: "set_preflight", report: report() });
		const recheck = consoleReducer(dismissed(), { type: "set_preflight", report: report(), refresh: true });

		expect(repaint.preflightDismissed).toBe(true);
		expect(recheck.preflightDismissed).toBe(false);
	});
});

describe("the rest of the strip", () => {
	it("keeps the report either way, so an expanded strip is always current", () => {
		const older = report(check("pi.binary", "ok"));
		const newer = report(check("pi.version", "warn"));

		const state = consoleReducer({ ...dismissed(), preflight: older }, { type: "set_preflight", report: newer });

		expect(state.preflight).toBe(newer);
	});

	it("stays closed on a report that says nothing worth reading", () => {
		const state = consoleReducer(dismissed(), { type: "set_preflight", report: report() });

		expect(state.preflightDismissed).toBe(true);
	});

	it("is not reopened by closing the drawer or switching a session", () => {
		const closed = consoleReducer(dismissed(), { type: "toggle_preflight" });
		expect(closed.preflightDismissed).toBe(true);
	});
});
