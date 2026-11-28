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
		reporters: process.env.GITHUB_ACTIONS ? ["dot", "github-actions"] : ["dot"],
		silent: "passed-only",
	},
});
