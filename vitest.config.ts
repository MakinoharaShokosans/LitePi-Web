/**
 * Test setup for the console: pure logic runs in Node, and the reducer is imported from
 * its `.tsx` module so the state machine is exercised exactly as the app ships it.
 */

import { defineConfig } from "vitest/config";

export default defineConfig({
	test: {
		globals: true,
		environment: "node",
		include: ["test/**/*.test.ts"],
		/*
		 * The waits that pin a process down ask for up to 15 seconds of their own, which is the
		 * budget a 2-vCPU runner needs to spawn pi, stream a turn and reclaim it. Vitest's
		 * default is 5 seconds per test, so the inner wait could never use the budget it was
		 * given: the suite passed here and timed out on the slower runner, in a test whose own
		 * assertion was fine. A hang is still caught — at 20 seconds instead of 5.
		 */
		testTimeout: 20_000,
		reporters: process.env.GITHUB_ACTIONS ? ["dot", "github-actions"] : ["dot"],
		silent: "passed-only",
	},
});
