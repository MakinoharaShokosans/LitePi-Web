/**
 * Every glyph SvgIcon can draw, gathered from the per-subject tables. The name union is
 * derived from this map, so a glyph cannot be named without being drawable.
 */
import { ACTION_GLYPHS } from "./icons-actions.tsx";
import { FILE_GLYPHS } from "./icons-files.tsx";
import { SESSION_GLYPHS } from "./icons-session.tsx";
import { TRANSPORT_GLYPHS } from "./icons-transport.tsx";
import { UI_GLYPHS } from "./icons-ui.tsx";

export const ICON_GLYPHS = {
	...ACTION_GLYPHS,
	...TRANSPORT_GLYPHS,
	...SESSION_GLYPHS,
	...FILE_GLYPHS,
	...UI_GLYPHS,
};

export type SvgIconName = keyof typeof ICON_GLYPHS;
