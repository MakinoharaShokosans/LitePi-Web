/** Morphing glyphs whose strokes slide between two states instead of swapping paths. */
import { SVG_BASE } from "./icons/svg-base.ts";

/** Mechanical linkage morphing icon: Sidebar rail collapse/expand */
export function SidebarMorphIcon({ collapsed, size = 15 }: { collapsed: boolean; size?: number }) {
	const t = "transform 220ms var(--ease-mechanical), opacity 180ms var(--ease-mechanical)";
	return (
		<svg width={size} height={size} {...SVG_BASE}>
			<rect x="3" y="4" width="18" height="16" />
			<line
				x1="9"
				y1="4"
				x2="9"
				y2="20"
				style={{
					transform: collapsed ? "translateX(-2px)" : "translateX(0px)",
					transition: t,
				}}
			/>
			<line
				x1="15"
				y1="9"
				x2="12"
				y2="12"
				style={{
					transformOrigin: "13.5px 12px",
					transform: collapsed ? "scaleX(-1)" : "scaleX(1)",
					transition: t,
				}}
			/>
			<line
				x1="12"
				y1="12"
				x2="15"
				y2="15"
				style={{
					transformOrigin: "13.5px 12px",
					transform: collapsed ? "scaleX(-1)" : "scaleX(1)",
					transition: t,
				}}
			/>
		</svg>
	);
}

/** Mechanical linkage morphing icon: Send arrow <-> Stop square */
export function SendStopMorphIcon({ running, size = 15 }: { running: boolean; size?: number }) {
	const t = "transform 200ms var(--ease-mechanical)";
	return (
		<svg width={size} height={size} {...SVG_BASE}>
			<line
				x1="12"
				y1="19"
				x2="12"
				y2="5"
				style={{
					transformOrigin: "12px 12px",
					transform: running ? "rotate(90deg) scaleY(0.55) translateY(-5px)" : "none",
					transition: t,
				}}
			/>
			<line
				x1="6"
				y1="11"
				x2="12"
				y2="5"
				style={{
					transformOrigin: "12px 12px",
					transform: running ? "rotate(-45deg) translate(3px, 4px)" : "none",
					transition: t,
				}}
			/>
			<line
				x1="18"
				y1="11"
				x2="12"
				y2="5"
				style={{
					transformOrigin: "12px 12px",
					transform: running ? "rotate(45deg) translate(-3px, 4px)" : "none",
					transition: t,
				}}
			/>
			<line
				x1="7"
				y1="17"
				x2="17"
				y2="17"
				style={{
					opacity: running ? 1 : 0.25,
					transition: t,
				}}
			/>
		</svg>
	);
}

/** Mechanical linkage morphing icon: Light Paper <-> Dark Blueprint */
export function ThemeMorphIcon({ dark, size = 15 }: { dark: boolean; size?: number }) {
	const t = "transform 240ms var(--ease-mechanical), opacity 200ms var(--ease-mechanical)";
	return (
		<svg width={size} height={size} {...SVG_BASE}>
			<circle
				cx="12"
				cy="12"
				r="4.5"
				style={{
					transformOrigin: "12px 12px",
					transform: dark ? "scale(0.65)" : "scale(1)",
					transition: t,
				}}
			/>
			<rect
				x="5"
				y="5"
				width="14"
				height="14"
				strokeDasharray="3 2"
				style={{
					transformOrigin: "12px 12px",
					transform: dark ? "rotate(0deg) scale(1)" : "rotate(45deg) scale(0.5)",
					opacity: dark ? 1 : 0,
					transition: t,
				}}
			/>
			<line x1="12" y1="3" x2="12" y2="5" style={{ opacity: dark ? 0 : 1, transition: t }} />
			<line x1="12" y1="19" x2="12" y2="21" style={{ opacity: dark ? 0 : 1, transition: t }} />
			<line x1="3" y1="12" x2="5" y2="12" style={{ opacity: dark ? 0 : 1, transition: t }} />
			<line x1="19" y1="12" x2="21" y2="12" style={{ opacity: dark ? 0 : 1, transition: t }} />
		</svg>
	);
}
