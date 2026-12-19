/**
 * Writing providers into `models.json`: the fields the panel manages are merged into what
 * the file already holds, the ones it does not stay byte-identical, and everything the
 * snapshot reports is a name rather than a value.
 */

import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { describeProviders, saveProvider, syncProviderModels } from "../../server/providers/index.ts";
import type { ProviderInput, ProviderView } from "../../shared/types.ts";

let agentDir: string;

beforeEach(async () => {
	agentDir = await mkdtemp(join(tmpdir(), "litepi-providers-"));
});

afterEach(async () => {
	await rm(agentDir, { recursive: true, force: true });
});

type ProviderFile = Record<string, Record<string, unknown>>;

/** Writes `providers` as the whole `models.json`, the way a hand-edited file looks. */
async function seed(providers: ProviderFile): Promise<void> {
	await writeFile(join(agentDir, "models.json"), `${JSON.stringify({ providers }, null, 2)}\n`, "utf8");
}

async function readProviders(): Promise<ProviderFile> {
	const text = await readFile(join(agentDir, "models.json"), "utf8");
	return (JSON.parse(text) as { providers: ProviderFile }).providers;
}

/** The smallest valid request; each test adds the fields it is about. */
function inputOf(changes: Partial<ProviderInput> = {}): ProviderInput {
	return {
		id: "custom",
		baseUrl: "https://api.example.test/v1",
		api: "openai-completions",
		models: [{ id: "m" }],
		...changes,
	};
}

/** The one provider the snapshot reports for a `models.json` entry, without live models. */
async function viewOf(id = "custom"): Promise<ProviderView> {
	const snapshot = await describeProviders(agentDir, []);
	const provider = snapshot.providers.find((entry) => entry.id === id);
	if (provider === undefined) throw new Error(`${id} is not in the snapshot`);
	return provider;
}

describe("syncProviderModels", () => {
	it("merges returned identities without losing current model/provider metadata", async () => {
		await seed({
			custom: {
				baseUrl: "https://api.example.test/v1",
				api: "openai-completions",
				customProviderFlag: true,
				models: [
					{ id: "kept", name: "old", contextWindow: 64000, cost: { input: 1 } },
					{ id: "removed", headers: { "X-Model": "keep-only-if-present" } },
				],
			},
			unconfigured: { models: [{ id: "manual" }] },
		});
		const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
			new Response(JSON.stringify({ data: [{ id: "kept", name: "Kept Model" }, { id: "new-model" }] }), {
				status: 200,
				headers: { "content-type": "application/json" },
			}),
		);
		try {
			expect(await syncProviderModels(agentDir)).toBe(true);
			expect(await readProviders()).toEqual({
				custom: {
					baseUrl: "https://api.example.test/v1",
					api: "openai-completions",
					customProviderFlag: true,
					models: [
						{ id: "kept", name: "Kept Model", contextWindow: 64000, cost: { input: 1 } },
						{ id: "new-model" },
					],
				},
				unconfigured: { models: [{ id: "manual" }] },
			});
			expect(fetchMock).toHaveBeenCalledTimes(1);
		} finally {
			fetchMock.mockRestore();
		}
	});

	it("does not overwrite provider edits made while the endpoint request is in flight", async () => {
		await seed({ custom: { baseUrl: "https://api.example.test/v1", api: "openai-completions", models: [{ id: "old" }] } });
		let finish!: (response: Response) => void;
		const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
		try {
			const syncing = syncProviderModels(agentDir);
			while (finish === undefined) await new Promise((resolve) => setTimeout(resolve, 0));
			await saveProvider(agentDir, inputOf({ baseUrl: "https://api.example.test/v2", models: [{ id: "manually-saved" }] }));
			finish(new Response(JSON.stringify({ data: [{ id: "remote" }] }), {
				status: 200,
				headers: { "content-type": "application/json" },
			}));
			expect(await syncing).toBe(false);
			expect((await readProviders()).custom).toMatchObject({ baseUrl: "https://api.example.test/v2", models: [{ id: "manually-saved" }] });
		} finally {
			fetchMock.mockRestore();
		}
	});
});

describe("saveProvider new fields", () => {
	it("writes headers, compat, authHeader, oauth and both per-model fields", async () => {
		await saveProvider(
			agentDir,
			inputOf({
				headers: { "X-Title": "console", "X-Key": "$TITLE_KEY" },
				compat: { supportsDeveloperRole: false, thinkingFormat: "deepseek" },
				authHeader: true,
				oauth: "radius",
				models: [
					{
						id: "m",
						cost: { input: 0.15, output: 1.2, cacheRead: 0, cacheWrite: 0.075 },
						samplingParams: { temperature: 0.2, top_p: 1 },
					},
				],
			}),
		);

		const entry = (await readProviders()).custom;
		expect(entry).toMatchObject({
			headers: { "X-Title": "console", "X-Key": "$TITLE_KEY" },
			compat: { supportsDeveloperRole: false, thinkingFormat: "deepseek" },
			authHeader: true,
			oauth: "radius",
		});
		expect(entry?.models).toEqual([
			{
				id: "m",
				cost: { input: 0.15, output: 1.2, cacheRead: 0, cacheWrite: 0.075 },
				samplingParams: { temperature: 0.2, top_p: 1 },
			},
		]);
	});

	it("describes header and compatibility names, and costs, but never a value", async () => {
		await seed({
			custom: {
				baseUrl: "https://api.example.test/v1",
				api: "openai-completions",
				headers: { "X-Title": "secret-title", "X-Key": "$TITLE_KEY" },
				compat: { supportsDeveloperRole: false },
				authHeader: true,
				models: [
					{
						id: "m",
						cost: { input: 0.15, output: 1.2 },
						samplingParams: { temperature: 0.2, response_format: { type: "json_object" } },
					},
				],
			},
		});

		const provider = await viewOf();
		expect(provider.headers).toEqual(["X-Title", "X-Key"]);
		expect(provider.compat).toEqual(["supportsDeveloperRole"]);
		expect(provider.authHeader).toBe(true);
		expect(provider.models[0]?.cost).toEqual({ input: 0.15, output: 1.2 });
		expect(provider.models[0]?.samplingParams).toEqual(["temperature", "response_format"]);

		const serialized = JSON.stringify(provider);
		expect(serialized).not.toContain("secret-title");
		expect(serialized).not.toContain("$TITLE_KEY");
		expect(serialized).not.toContain("0.2");
		expect(serialized).not.toContain("json_object");
	});

	it("keeps a stored header value when the panel sends the name with an empty value", async () => {
		await seed({ custom: { baseUrl: "https://api.example.test/v1", api: "openai-completions", headers: { "X-Key": "$TITLE_KEY" } } });

		await saveProvider(agentDir, inputOf({ headers: { "X-Key": "", "X-New": "value" } }));

		expect((await readProviders()).custom?.headers).toEqual({ "X-Key": "$TITLE_KEY", "X-New": "value" });
	});

	it("drops the provider fields an empty request clears", async () => {
		await seed({
			custom: {
				baseUrl: "https://api.example.test/v1",
				api: "openai-completions",
				headers: { "X-Key": "k" },
				compat: { supportsStore: true },
				authHeader: true,
				models: [{ id: "m", cost: { input: 1, output: 2 }, samplingParams: { temperature: 1 } }],
			},
		});

		await saveProvider(agentDir, inputOf({ headers: {}, compat: {}, authHeader: false, models: [{ id: "m", cost: {}, samplingParams: {} }] }));

		const entry = (await readProviders()).custom;
		expect(entry).not.toHaveProperty("headers");
		expect(entry).not.toHaveProperty("compat");
		expect(entry).not.toHaveProperty("authHeader");
		expect(entry?.models).toEqual([{ id: "m" }]);
	});

	it("keeps every key it does not manage, at provider, model and cost level", async () => {
		await seed({
			custom: {
				baseUrl: "https://api.example.test/v1",
				api: "openai-completions",
				httpProxy: "http://127.0.0.1:7890",
				headers: { "X-Key": "k" },
				models: [
					{
						id: "m",
						headers: { "X-Model": "kept" },
						inputLimits: { maxRequestBytes: 2000000 },
						cost: { input: 1, output: 2, imageOutput: 3 },
						promptCache: { shortTtlSeconds: 300 },
					},
				],
				modelOverrides: { "builtin/m": { name: "护着的名字", headers: { "X-O": "kept" } } },
			},
		});

		await saveProvider(
			agentDir,
			inputOf({
				headers: { "X-Key": "" },
				models: [{ id: "m", cost: { input: 4 } }],
				modelOverrides: [{ id: "builtin/m" }],
			}),
		);

		const entry = (await readProviders()).custom;
		expect(entry?.httpProxy).toBe("http://127.0.0.1:7890");
		expect(entry?.headers).toEqual({ "X-Key": "k" });
		// Only the prices the request named are written; the rest of the cost object stays.
		expect(entry?.models).toEqual([
			{
				id: "m",
				headers: { "X-Model": "kept" },
				inputLimits: { maxRequestBytes: 2000000 },
				cost: { input: 4, imageOutput: 3 },
				promptCache: { shortTtlSeconds: 300 },
			},
		]);
		expect(entry?.modelOverrides).toEqual({ "builtin/m": { name: "护着的名字", headers: { "X-O": "kept" } } });
	});
});

describe("saveProvider modelOverrides", () => {
	it("merges cost per number and thinkingLevelMap per level", async () => {
		await seed({
			custom: {
				baseUrl: "https://api.example.test/v1",
				api: "openai-completions",
				modelOverrides: {
					"builtin/m": {
						name: "旧名字",
						cost: { input: 1, output: 2 },
						thinkingLevelMap: { off: null, high: "high" },
					},
				},
			},
		});

		await saveProvider(
			agentDir,
			inputOf({
				modelOverrides: [
					{
						id: "builtin/m",
						cost: { input: 3 },
						thinkingLevelMap: { high: "max", low: "low" },
					},
				],
			}),
		);

		expect((await readProviders()).custom?.modelOverrides).toEqual({
			"builtin/m": {
				name: "旧名字",
				cost: { input: 3, output: 2 },
				thinkingLevelMap: { off: null, high: "max", low: "low" },
			},
		});
	});

	it("writes a new override and reports the fields it sets", async () => {
		await saveProvider(
			agentDir,
			inputOf({
				modelOverrides: [
					{
						id: "builtin/m",
						name: "新的",
						reasoning: false,
						contextWindow: 200000,
						maxTokens: 8192,
						cost: { input: 2, cacheWrite: 0.5 },
						samplingParams: { temperature: 0.5 },
						thinkingLevelMap: { off: null, max: "max" },
					},
				],
			}),
		);

		const provider = await viewOf();
		expect(provider.modelOverrides).toEqual([
			{
				id: "builtin/m",
				fields: [
					"name",
					"reasoning",
					"contextWindow",
					"maxTokens",
					"cost.input",
					"cost.cacheWrite",
					"samplingParams",
					"thinkingLevelMap",
				],
			},
		]);
	});

	it("drops an id the panel no longer lists and never writes an empty one", async () => {
		await seed({
			custom: {
				baseUrl: "https://api.example.test/v1",
				api: "openai-completions",
				modelOverrides: { "builtin/old": { name: "old" }, "builtin/kept": { name: "kept" } },
			},
		});

		await saveProvider(agentDir, inputOf({ modelOverrides: [{ id: "builtin/kept" }] }));
		expect(Object.keys((await readProviders()).custom?.modelOverrides ?? {})).toEqual(["builtin/kept"]);

		// An override with nothing to say leaves no key behind, and no empty object either.
		await saveProvider(agentDir, inputOf({ modelOverrides: [{ id: "builtin/kept" }, { id: "builtin/fresh" }] }));
		expect(Object.keys((await readProviders()).custom?.modelOverrides ?? {})).toEqual(["builtin/kept"]);
	});

	it("removes the whole field when the last override goes", async () => {
		await seed({
			custom: {
				baseUrl: "https://api.example.test/v1",
				api: "openai-completions",
				modelOverrides: { "builtin/m": { reasoning: true } },
			},
		});

		await saveProvider(agentDir, inputOf({ modelOverrides: [] }));

		expect((await readProviders()).custom).not.toHaveProperty("modelOverrides");
	});
});

describe("saveProvider rejections", () => {
	/** Runs one bad request and asserts nothing was written. */
	async function expectBadRequest(input: ProviderInput, mentions: string[]): Promise<void> {
		const rejection = await saveProvider(agentDir, input).catch((cause: unknown) => cause);
		expect(rejection).toMatchObject({ status: 400 });
		const message = (rejection as Error).message;
		for (const fragment of mentions) expect(message).toContain(fragment);
		await expect(readFile(join(agentDir, "models.json"), "utf8")).rejects.toThrow();
	}

	it("rejects headers that are not an object of strings", async () => {
		await expectBadRequest(inputOf({ headers: { "X-Key": 1 } as unknown as Record<string, string> }), ["headers.X-Key"]);
		await expectBadRequest(inputOf({ headers: ["X-Key"] as unknown as Record<string, string> }), ["headers"]);
	});

	it("rejects compat and samplingParams that are not a JSON object", async () => {
		await expectBadRequest(inputOf({ compat: [1, 2] as unknown as Record<string, unknown> }), ["compat"]);
		await expectBadRequest(
			inputOf({ models: [{ id: "m", samplingParams: "temperature" as unknown as Record<string, unknown> }] }),
			["models.m.samplingParams"],
		);
		await expectBadRequest(
			inputOf({ modelOverrides: [{ id: "builtin/m", samplingParams: 5 as unknown as Record<string, unknown> }] }),
			["modelOverrides.builtin/m.samplingParams"],
		);
	});

	it("rejects an oauth flow other than radius, and one without a baseUrl", async () => {
		await expectBadRequest(inputOf({ oauth: "device" as unknown as "radius" }), ["oauth"]);
		await expectBadRequest(inputOf({ baseUrl: "", oauth: "radius" }), ["oauth", "baseUrl"]);
	});

	it("rejects a cost that is not a finite number of at least zero", async () => {
		for (const amount of [-1, Number.NaN, Number.POSITIVE_INFINITY, "1" as unknown as number]) {
			await expectBadRequest(inputOf({ models: [{ id: "m", cost: { input: amount } }] }), ["models.m.cost.input"]);
		}
		await expectBadRequest(
			inputOf({ modelOverrides: [{ id: "builtin/m", cost: { cacheWrite: -0.5 } }] }),
			["modelOverrides.builtin/m.cost.cacheWrite"],
		);
	});

	it("rejects a modelOverrides entry without an id", async () => {
		await expectBadRequest(inputOf({ modelOverrides: [{ id: "" }] }), ["modelOverrides id"]);
	});

	it("rejects a thinkingLevelMap value that is neither a string nor null", async () => {
		await expectBadRequest(
			inputOf({
				modelOverrides: [
					{ id: "builtin/m", thinkingLevelMap: { high: 3 as unknown as string } },
				],
			}),
			["modelOverrides.builtin/m.thinkingLevelMap.high"],
		);
	});
});
