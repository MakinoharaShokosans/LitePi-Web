import type { CSSProperties } from "react";
import { ICON_GLYPHS, type SvgIconName } from "./icons/index.ts";
import { GLYPH_INSET, SVG_BASE } from "./icons/svg-base.ts";

export type { SvgIconName };

export interface SvgIconProps {
	name: SvgIconName;
	size?: number;
	className?: string;
	style?: CSSProperties;
	rotated?: boolean;
}

export function SvgIcon({ name, size = 15, className, style, rotated }: SvgIconProps) {
	const mergedStyle: CSSProperties = rotated
		? {
				transform: "rotate(180deg)",
				transition: "transform var(--duration-fast) var(--ease-mechanical)",
				...style,
			}
		: {
				transition: "transform var(--duration-fast) var(--ease-mechanical)",
				...style,
			};

	return (
		<svg
			width={size}
			height={size}
			className={className === undefined ? "icon" : `icon ${className}`}
			style={mergedStyle}
			{...SVG_BASE}
		>
			{/* No <title>: the browser tooltip would duplicate the console's own lead tip. */}
			<g transform={GLYPH_INSET}>{ICON_GLYPHS[name]}</g>
		</svg>
	);
}
