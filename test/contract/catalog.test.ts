/**
 * The console's provider list is generated from pi and checked in. When a local managed
 * pi installation is present on this machine, verify the checked-in catalog matches it.
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { BUILTIN_PROVIDERS } from "../../server/pi/catalog.ts";

function installedProvidersDir(): string | undefined {
	const agentDir = process.env.PI_CODING_AGENT_DIR ?? join(homedir(), ".pi", "agent");
	const currentFile = join(agentDir, "install", "current-version");
	if (!existsSync(currentFile)) return undefined;
	const version = readFileSync(currentFile, "utf8").trim();
	const dir = join(agentDir, "install", "releases", version, "node_modules", "@earendil-works", "pi-ai", "dist", "providers");
	return existsSync(dir) ? dir : undefined;
}

describe("the console provider list", () => {
	it("lists every provider once with valid metadata", () => {
		expect(BUILTIN_PROVIDERS.length).toBeGreaterThan(0);
		const ids = BUILTIN_PROVIDERS.map((provider) => provider.id);
		expect(new Set(ids).size).toBe(ids.length);
		for (const provider of BUILTIN_PROVIDERS) {
			expect(provider.id.length).toBeGreaterThan(0);
			expect(provider.name.length).toBeGreaterThan(0);
			expect(Array.isArray(provider.env)).toBe(true);
		}
	});

	it("matches the locally installed pi provider catalog when present", () => {
		const providersDir = installedProvidersDir();
		if (!providersDir) return;
		const installedIds = readdirSync(providersDir)
			.filter((name) => name.endsWith(".models.js"))
			.map((name) => name.slice(0, -".models.js".length))
			.sort();
		expect(BUILTIN_PROVIDERS.map((provider) => provider.id).sort()).toEqual(installedIds);
	});
});
