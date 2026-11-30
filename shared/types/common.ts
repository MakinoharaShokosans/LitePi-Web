/**
 * The two scalars the rest of the contract spells the same way.
 *
 * `ThinkingLevel` is pi's own ladder, quoted by session state, by the event stream and by the
 * bootstrap payload; `Theme` is the console's light/dark choice, which is not pi's `theme` key.
 */

export type ThinkingLevel = "off" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max";

export type Theme = "light" | "dark";
