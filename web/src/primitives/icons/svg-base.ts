/** Attributes every primitives icon SVG shares, so a glyph only has to supply its geometry. */
export const SVG_BASE = {
	viewBox: "0 0 24 24",
	fill: "none",
	stroke: "currentColor",
	strokeWidth: 1.5,
	strokeLinecap: "square" as const,
	strokeLinejoin: "miter" as const,
	"aria-hidden": true,
};
