/** Attributes every primitives icon SVG shares, so a glyph only has to supply its geometry. */
export const SVG_BASE = {
	viewBox: "0 0 24 24",
	fill: "none",
	stroke: "currentColor",
	strokeWidth: 1.55,
	strokeLinecap: "round" as const,
	strokeLinejoin: "round" as const,
	"aria-hidden": true,
};

/**
 * The inset a glyph is drawn through: 0.85 about the centre, which moves the drawing off the
 * 3..21 rails it was authored on and leaves about 4.5 units of air on every side.
 *
 * A glyph used to fill its box, so at 12px the margin was 1.5px and the icon read as pressed
 * against the text beside it. The scale is about the middle of the viewBox, so a glyph stays
 * centred; the stroke is set in `global.css` at 1.55 so that 1.55 x 0.85 lands on the 1.3 that reads
 * as a hairline at 12px without the mark losing its presence at 16.
 */
export const GLYPH_INSET = "translate(1.8 1.8) scale(0.85)";
