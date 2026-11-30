/**
 * The model catalog the demo offers: one default model, two alternatives, and the
 * thinking levels every demo model claims to support.
 */

import type { ModelChoice, PiUsage, ThinkingLevel } from "../types.ts";

export const MODEL: ModelChoice = {
	provider: "anthropic",
	id: "claude-sonnet-4-5",
	name: "Claude Sonnet 4.5",
	api: "anthropic-messages",
	contextWindow: 200000,
	reasoning: true,
};

export const MODELS: ModelChoice[] = [
	MODEL,
	{
		provider: "openai",
		id: "gpt-5.2-codex",
		name: "GPT-5.2 Codex",
		api: "openai-responses",
		contextWindow: 400000,
		reasoning: true,
	},
	{
		provider: "google",
		id: "gemini-3-pro",
		name: "Gemini 3 Pro",
		api: "google-generative-ai",
		contextWindow: 1000000,
		reasoning: true,
	},
];

export const THINKING_LEVELS: ThinkingLevel[] = ["off", "minimal", "low", "medium", "high"];

export const USAGE: PiUsage = {
	input: 8420,
	output: 1260,
	cacheRead: 18400,
	cacheWrite: 2100,
	totalTokens: 30180,
	cost: { total: 0.084 },
};
