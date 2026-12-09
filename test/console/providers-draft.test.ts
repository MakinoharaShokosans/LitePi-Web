/**
 * The rules the provider panel saves by: how a provider becomes a draft, how a draft
 * becomes a request, and what blocks a save before it is sent. The panel itself is React
 * and is exercised through these functions, so this is where the behaviour is pinned.
 */

import { describe, expect, it } from "vitest";
import type { ProviderView } from "../../web/src/api/types.ts";
import {
	EMPTY_COST,
	EMPTY_DRAFT,
	EMPTY_MODEL,
	EMPTY_OVERRIDE,
	PRICE_ERROR,
	amountOf,
	badPrice,
	draftFrom,
	overrideOf,
	parseObjectText,
	problemsOf,
	toInput,
	type Draft,
} from "../../web/src/features/providers/draft.ts";

/** A provider as the panel lists one; each test sets only the fields it is about. */
function viewOf(changes: Partial<ProviderView> = {}): ProviderView {
	return {
		id: "demo",
		baseUrl: "https://api.example.test/v1",
		api: "openai-completions",
		models: [{ id: "fast", contextWindow: 128000 }],
		credential: "config",
		builtin: false,
		oauth: false,
		oauthCredential: false,
		env: [],
		fromConfig: true,
		liveModels: 1,
		...changes,
	};
}

/** A draft that saves cleanly; each test edits the one field it is about. */
function draftOf(changes: Partial<Draft> = {}): Draft {
	return {
		...EMPTY_DRAFT,
		id: "demo",
		baseUrl: "https://api.example.test/v1",
		models: [{ ...EMPTY_MODEL, id: "fast", contextWindow: "128000" }],
		...changes,
	};
}

describe("draftFrom -> toInput", () => {
	it("round-trips a provider with models, costs and overrides", () => {
		const view = viewOf({
			name: "Demo",
			headers: ["x-api-key"],
			models: [
				{
					id: "fast",
					name: "Fast",
					contextWindow: 200000,
					reasoning: true,
					image: true,
					cost: { input: 1.5, output: 0, cacheRead: 0.25 },
				},
			],
			modelOverrides: [{ id: "slow", fields: ["cost.input", "name"] }],
		});
		expect(toInput(draftFrom(view))).toEqual({
			id: "demo",
			name: "Demo",
			baseUrl: "https://api.example.test/v1",
			api: "openai-completions",
			headers: { "x-api-key": "" },
			models: [
				{
					id: "fast",
					name: "Fast",
					contextWindow: 200000,
					reasoning: true,
					image: true,
					cost: { input: 1.5, output: 0, cacheRead: 0.25 },
				},
			],
			modelOverrides: [{ id: "slow" }],
		});
	});

	it("reads each override as a row the file already has", () => {
		const draft = draftFrom(viewOf({ modelOverrides: [{ id: "slow", fields: ["cost.input"] }] }));
		const [row] = draft.modelOverrides;
		expect(row).toEqual({ ...EMPTY_OVERRIDE, id: "slow", existing: true, fields: ["cost.input"] });
		expect(row?.cost).toEqual(EMPTY_COST);
	});

	it("keeps a stored key out of the request until the user types one", () => {
		const draft = draftFrom(viewOf());
		expect(draft.apiKey).toBe("");
		expect(draft.apiKeyTouched).toBe(false);
		expect("apiKey" in toInput(draft)).toBe(false);
	});

	it("sends a typed key trimmed", () => {
		expect(toInput({ ...draftFrom(viewOf()), apiKeyTouched: true, apiKey: "  sk-1  " }).apiKey).toBe("sk-1");
	});

	it("starts a provider that lists no models with one blank 128000 row", () => {
		const draft = draftFrom(viewOf({ models: [] }));
		expect(draft.models).toEqual([{ ...EMPTY_MODEL, contextWindow: "128000", cost: { ...EMPTY_COST } }]);
		expect(toInput(draft).models).toEqual([]);
	});

	it("sends header names only and drops a blank one", () => {
		const draft: Draft = {
			...draftFrom(viewOf({ headers: ["x-api-key"] })),
			headers: [
				{ name: "x-api-key", value: "" },
				{ name: "   ", value: "v" },
			],
		};
		expect(toInput(draft).headers).toEqual({ "x-api-key": "" });
	});
});

describe("amountOf", () => {
	it("leaves a blank box unset", () => {
		expect(amountOf("")).toBeUndefined();
	});

	it("reads zero as zero rather than as unset", () => {
		expect(amountOf("0")).toBe(0);
	});

	it("reads a fractional price", () => {
		expect(amountOf("1.5")).toBe(1.5);
	});

	it("refuses anything that is not a number", () => {
		expect(amountOf("abc")).toBeNull();
	});
});

describe("badPrice", () => {
	it("is clean when every box is blank", () => {
		expect(badPrice({ ...EMPTY_COST })).toBe(false);
	});

	it("flags a negative price", () => {
		expect(badPrice({ ...EMPTY_COST, input: "-1" })).toBe(true);
	});

	it("flags a non-numeric price", () => {
		expect(badPrice({ ...EMPTY_COST, output: "abc" })).toBe(true);
	});
});

describe("parseObjectText", () => {
	it("refuses text that is not JSON", () => {
		const parsed = parseObjectText("{");
		expect(parsed.ok).toBe(false);
		expect(parsed.ok === false && parsed.message.length > 0).toBe(true);
	});

	it("refuses a JSON array, which is not an object box", () => {
		expect(parseObjectText('["a"]')).toEqual({ ok: false, message: "需要一个 JSON 对象" });
	});

	it("sends nothing for an empty box, so the file keeps its value", () => {
		const parsed = parseObjectText("   ");
		expect(parsed).toEqual({ ok: true });
		expect(parsed.ok === true && parsed.value).toBeUndefined();
	});
});

describe("overrideOf", () => {
	it("drops a row with no id yet", () => {
		expect(overrideOf({ ...EMPTY_OVERRIDE, name: "Slow", existing: true })).toBeUndefined();
	});

	it("sends only the id when the boxes are blank", () => {
		expect(overrideOf({ ...EMPTY_OVERRIDE, id: "  slow  " })).toEqual({ id: "slow" });
	});

	it("writes a false reasoning and both JSON maps", () => {
		expect(
			overrideOf({
				...EMPTY_OVERRIDE,
				id: "slow",
				existing: true,
				reasoning: "false",
				samplingParams: '{"temperature":0.2}',
				thinkingLevelMap: '{"high":"p"}',
			}),
		).toEqual({ id: "slow", reasoning: false, samplingParams: { temperature: 0.2 }, thinkingLevelMap: { high: "p" } });
	});
});

describe("problemsOf", () => {
	it("finds nothing wrong with a draft that can be saved", () => {
		expect(problemsOf(draftOf())).toEqual({});
	});

	it("asks for an id", () => {
		expect(problemsOf(draftOf({ id: "  " })).id).toBe("必填");
	});

	it("checks the id against the rule the bridge keys by", () => {
		expect(problemsOf(draftOf({ id: "bad id" })).id).toBe("只能用字母、数字和 . _ -");
		expect(problemsOf(draftOf({ id: "openai.gpt-4_x" })).id).toBeUndefined();
	});

	it("refuses two models with the same id", () => {
		const models = [
			{ ...EMPTY_MODEL, id: "fast", contextWindow: "128000" },
			{ ...EMPTY_MODEL, id: " fast ", contextWindow: "128000" },
		];
		expect(problemsOf(draftOf({ models })).models).toBe("有重复的模型 id");
	});

	it("asks for at least one model id", () => {
		expect(problemsOf(draftOf({ models: [{ ...EMPTY_MODEL }] })).models).toBe("至少填一个模型 id");
	});

	it("names the header that cannot be sent", () => {
		expect(problemsOf(draftOf({ headers: [{ name: "x key", value: "" }] })).headers).toBe(
			"「x key」不是合法的请求头名称",
		);
	});

	it("refuses two headers with the same name", () => {
		const headers = [
			{ name: "x-api-key", value: "" },
			{ name: " x-api-key ", value: "" },
		];
		expect(problemsOf(draftOf({ headers })).headers).toBe("有重复的请求头名称");
	});

	it("carries the price error for a model", () => {
		const models = [{ ...EMPTY_MODEL, id: "fast", cost: { ...EMPTY_COST, input: "-1" } }];
		expect(problemsOf(draftOf({ models })).modelCost).toBe(PRICE_ERROR);
	});

	it("carries the price error for an override", () => {
		const modelOverrides = [{ ...EMPTY_OVERRIDE, id: "slow", cost: { ...EMPTY_COST, output: "abc" } }];
		expect(problemsOf(draftOf({ modelOverrides })).overrideCost).toBe(PRICE_ERROR);
	});

	it("refuses two overrides with the same id", () => {
		const modelOverrides = [
			{ ...EMPTY_OVERRIDE, id: "slow" },
			{ ...EMPTY_OVERRIDE, id: " slow " },
		];
		expect(problemsOf(draftOf({ modelOverrides })).overrides).toBe("有重复的模型 id");
	});

	it("keys a JSON parse error by the box it belongs to", () => {
		const problems = problemsOf(
			draftOf({
				compat: "{",
				models: [{ ...EMPTY_MODEL, id: "fast", samplingParams: "[" }],
				modelOverrides: [{ ...EMPTY_OVERRIDE, id: "slow", thinkingLevelMap: "[]" }],
			}),
		);
		expect(Object.keys(problems.json ?? {})).toEqual(["compat", "model.0.samplingParams", "override.0.thinkingLevelMap"]);
	});
});
