/**
 * `bridge.config.json` plus the environment: the file holds what never changes per run,
 * the environment can override it, and a hand-edited file with one bad value still starts.
 */

import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadConfig, readBridgeFile } from "../server/config.ts";

describe("readBridgeFile", () => {
	it("reads the host and port it finds", () => {
		expect(readBridgeFile(join(import.meta.dirname, "fixtures", "bridge.config.json"))).toEqual({
			host: "0.0.0.0",
			port: 5000,
		});
	});

	it("reads nothing from a missing file", () => {
		expect(readBridgeFile("/nonexistent/bridge.config.json")).toEqual({});
	});
});

describe("loadConfig", () => {
	it("prefers the file over the built-in defaults", () => {
		const config = loadConfig({}, { host: "0.0.0.0", port: 5000 });
		expect(config).toMatchObject({ host: "0.0.0.0", port: 5000 });
	});

	it("prefers the environment over the file", () => {
		const config = loadConfig({ PI_WEB_HOST: "127.0.0.1", PI_WEB_PORT: "6000" }, { host: "0.0.0.0", port: 5000 });
		expect(config).toMatchObject({ host: "127.0.0.1", port: 6000 });
	});

	it("falls back to loopback and 4319 with no file and no environment", () => {
		expect(loadConfig({}, {})).toMatchObject({ host: "127.0.0.1", port: 4319 });
	});
});
