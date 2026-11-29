import type { CSSProperties } from "react";

export type SvgIconName =
  | "plus"
  | "search"
  | "edit"
  | "trash"
  | "check"
  | "close"
  | "deny"
  | "copy"
  | "artifact"
  | "refresh"
  | "docker"
  | "book"
  | "play"
  | "stop"
  | "pause"
  | "tasks"
  | "terminal"
  | "settings"
  | "crosshair"
  | "chevron"
  | "inject"
  | "compact"
  | "shield"
  | "workspace"
  | "warning"
  | "drawer"
  | "more"
  | "folder"
  | "folderOpen"
  | "chevronRight"
  | "note"
  | "brain"
  | "coins"
  | "branch"
  | "plug"
  | "chip"
  | "queue"
  | "image"
  | "save";

export interface SvgIconProps {
  name: SvgIconName;
  size?: number;
  className?: string;
  style?: CSSProperties;
  rotated?: boolean;
}

const SVG_BASE = {
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.5,
  strokeLinecap: "square" as const,
  strokeLinejoin: "miter" as const,
  "aria-hidden": true,
};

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
    <svg width={size} height={size} className={className} style={mergedStyle} {...SVG_BASE}>
      {/* No <title>: the browser tooltip would duplicate the console's own lead tip. */}
      {renderIconPaths(name)}
    </svg>
  );
}

function renderIconPaths(name: SvgIconName) {
  switch (name) {
    case "plus":
      return (
        <>
          <line x1="12" y1="5" x2="12" y2="19" />
          <line x1="5" y1="12" x2="19" y2="12" />
        </>
      );
    case "search":
      return (
        <>
          <circle cx="10.5" cy="10.5" r="5.5" />
          <line x1="14.5" y1="14.5" x2="19.5" y2="19.5" />
          <line x1="10.5" y1="8.5" x2="10.5" y2="12.5" />
          <line x1="8.5" y1="10.5" x2="12.5" y2="10.5" />
        </>
      );
    case "edit":
      return (
        <>
          <polygon points="15 4 20 9 9 20 4 20 4 15 15 4" />
          <line x1="13" y1="6" x2="18" y2="11" />
        </>
      );
    case "trash":
      return (
        <>
          <line x1="4" y1="6" x2="20" y2="6" />
          <polyline points="9 6 9 4 15 4 15 6" />
          <polygon points="6 6 18 6 17 20 7 20" />
          <line x1="10" y1="10" x2="10" y2="16" />
          <line x1="14" y1="10" x2="14" y2="16" />
        </>
      );
    case "check":
      return (
        <>
          <polyline points="4 12.5 9.5 18 20 6.5" />
          <polyline points="4 16.5 9.5 21 15 15" opacity="0.45" />
        </>
      );
    case "close":
      return (
        <>
          <line x1="6" y1="6" x2="18" y2="18" />
          <line x1="18" y1="6" x2="6" y2="18" />
        </>
      );
    case "deny":
      return (
        <>
          <rect x="4" y="4" width="16" height="16" />
          <line x1="6" y1="18" x2="18" y2="6" />
        </>
      );
    case "copy":
      return (
        <>
          <rect x="8" y="8" width="12" height="12" />
          <polyline points="16 8 16 4 4 4 4 16 8 16" />
        </>
      );
    case "artifact":
      return (
        <>
          <polyline points="14 3 5 3 5 21 19 21 19 8 14 3" />
          <polyline points="14 3 14 8 19 8" />
          <line x1="8" y1="13" x2="16" y2="13" />
          <line x1="8" y1="17" x2="13" y2="17" />
        </>
      );
    case "refresh":
      return (
        <>
          <polyline points="18 4 18 9 13 9" />
          <path d="M18 9 A7 7 0 1 0 19 14" />
        </>
      );
    case "docker":
      return (
        <>
          <rect x="4" y="10" width="4.5" height="4" />
          <rect x="9.75" y="10" width="4.5" height="4" />
          <rect x="15.5" y="10" width="4.5" height="4" />
          <rect x="9.75" y="5" width="4.5" height="4" />
          <path d="M3 15.5h18c-.6 3.1-3.1 4.8-8.8 4.8S4 18.6 3 15.5z" />
        </>
      );
    case "play":
      return <polygon points="7 5 19 12 7 19" />;
    case "stop":
      return <rect x="6" y="6" width="12" height="12" />;
    case "pause":
      return (
        <>
          <line x1="9" y1="6" x2="9" y2="18" />
          <line x1="15" y1="6" x2="15" y2="18" />
        </>
      );
    case "book":
      return (
        <>
          <rect x="4" y="4" width="16" height="16" />
          <line x1="9" y1="4" x2="9" y2="20" />
          <line x1="12" y1="9" x2="17" y2="9" />
          <line x1="12" y1="13" x2="17" y2="13" />
        </>
      );
    case "tasks":
      return (
        <>
          <rect x="4" y="5" width="4" height="4" />
          <line x1="11" y1="7" x2="20" y2="7" />
          <rect x="4" y="11" width="4" height="4" />
          <line x1="11" y1="13" x2="20" y2="13" />
          <rect x="4" y="17" width="4" height="4" />
          <line x1="11" y1="19" x2="17" y2="19" />
        </>
      );
    case "terminal":
      return (
        <>
          <rect x="3" y="4" width="18" height="16" />
          <polyline points="7 9 11 12 7 15" />
          <line x1="13" y1="15" x2="17" y2="15" />
        </>
      );
    case "settings":
      return (
        <>
          <circle cx="12" cy="12" r="3.5" />
          <line x1="12" y1="3" x2="12" y2="6" />
          <line x1="12" y1="18" x2="12" y2="21" />
          <line x1="3" y1="12" x2="6" y2="12" />
          <line x1="18" y1="12" x2="21" y2="12" />
          <line x1="5.6" y1="5.6" x2="7.8" y2="7.8" />
          <line x1="16.2" y1="16.2" x2="18.4" y2="18.4" />
          <line x1="18.4" y1="5.6" x2="16.2" y2="7.8" />
          <line x1="7.8" y1="16.2" x2="5.6" y2="18.4" />
        </>
      );
    case "crosshair":
      return (
        <>
          <line x1="12" y1="3" x2="12" y2="8" />
          <line x1="12" y1="16" x2="12" y2="21" />
          <line x1="3" y1="12" x2="8" y2="12" />
          <line x1="16" y1="12" x2="21" y2="12" />
          <rect x="9" y="9" width="6" height="6" />
        </>
      );
    case "chevron":
      return <polyline points="6 9 12 15 18 9" />;
    case "inject":
      return (
        <>
          <polyline points="9 5 4 5 4 19 19 19 19 14" />
          <line x1="19" y1="5" x2="10" y2="14" />
          <polyline points="10 9 10 14 15 14" />
        </>
      );
    case "compact":
      return (
        <>
          <line x1="4" y1="6" x2="20" y2="6" />
          <line x1="4" y1="18" x2="20" y2="18" />
          <polyline points="9 10 12 13 15 10" />
          <polyline points="9 14 12 11 15 14" opacity="0.4" />
        </>
      );
    case "shield":
      return (
        <>
          <polygon points="12 3 20 6.5 20 12.5 12 20.5 4 12.5 4 6.5" />
          <line x1="12" y1="8" x2="12" y2="15" />
        </>
      );
    case "workspace":
      return (
        <>
          <polygon points="12 3 20 7.5 20 16.5 12 21 4 16.5 4 7.5" />
          <polyline points="4 7.5 12 12 20 7.5" />
          <line x1="12" y1="12" x2="12" y2="21" />
        </>
      );
    case "warning":
      return (
        <>
          <polygon points="12 3.5 21 19.5 3 19.5" />
          <line x1="12" y1="10" x2="12" y2="14" />
          <line x1="12" y1="16.5" x2="12" y2="17" />
        </>
      );
    case "drawer":
      return (
        <>
          <rect x="3" y="4" width="18" height="16" />
          <line x1="15" y1="4" x2="15" y2="20" />
        </>
      );
    case "more":
      return (
        <>
          <circle cx="5" cy="12" r="1.4" fill="currentColor" stroke="none" />
          <circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none" />
          <circle cx="19" cy="12" r="1.4" fill="currentColor" stroke="none" />
        </>
      );
    case "folder":
      return <path d="M3 6.5h6l2 2h10v9.5H3z" />;
    case "folderOpen":
      return (
        <>
          <path d="M3 6.5h6l2 2h9v3H5.5L3 18z" />
          <path d="M3 18l2.5-6.5h15.5l-2.5 6.5z" />
        </>
      );
    case "chevronRight":
      return <polyline points="9 6 15 12 9 18" />;
    case "brain":
      return (
        <>
          <path d="M12 5.5a3 3 0 0 0-5.7 1.3A3 3 0 0 0 5 12.3a3.2 3.2 0 0 0 1.6 4.4A2.9 2.9 0 0 0 12 18.5z" />
          <path d="M12 5.5a3 3 0 0 1 5.7 1.3A3 3 0 0 1 19 12.3a3.2 3.2 0 0 1-1.6 4.4A2.9 2.9 0 0 1 12 18.5z" />
          <line x1="12" y1="5.5" x2="12" y2="18.5" />
        </>
      );
    case "coins":
      return (
        <>
          <ellipse cx="12" cy="6.5" rx="7" ry="2.8" />
          <path d="M5 6.5v5c0 1.5 3.1 2.8 7 2.8s7-1.3 7-2.8v-5" />
          <path d="M5 11.5v5c0 1.5 3.1 2.8 7 2.8s7-1.3 7-2.8v-5" />
        </>
      );
    case "branch":
      return (
        <>
          <circle cx="7" cy="5.5" r="2" />
          <circle cx="7" cy="18.5" r="2" />
          <circle cx="17" cy="9.5" r="2" />
          <line x1="7" y1="7.5" x2="7" y2="16.5" />
          <path d="M17 11.5c0 3-3 2.5-5 4-1 .8-2 1.5-3 1.5" />
        </>
      );
    case "plug":
      return (
        <>
          <path d="M9 3v5M15 3v5" />
          <rect x="6" y="8" width="12" height="6" />
          <path d="M12 14v7" />
        </>
      );
    case "chip":
      return (
        <>
          <rect x="6" y="6" width="12" height="12" />
          <rect x="10" y="10" width="4" height="4" />
          <path d="M9 3v3M15 3v3M9 18v3M15 18v3M3 9h3M3 15h3M18 9h3M18 15h3" />
        </>
      );
    case "queue":
      return (
        <>
          <line x1="4" y1="7" x2="20" y2="7" />
          <line x1="4" y1="12" x2="20" y2="12" />
          <line x1="4" y1="17" x2="13" y2="17" />
        </>
      );
    case "image":
      return (
        <>
          <rect x="4" y="5" width="16" height="14" />
          <circle cx="9" cy="10" r="1.5" />
          <polyline points="5 17 11 12 15 15 17 13 20 16" />
        </>
      );
    case "save":
      return (
        <>
          <path d="M12 3.5v10" />
          <polyline points="7.5 9.5 12 14 16.5 9.5" />
          <path d="M4.5 15.5v4.5h15v-4.5" />
        </>
      );
    case "note":
      return (
        <>
          <path d="M5 4h14v11l-5 5H5z" />
          <polyline points="14 20 14 15 19 15" />
          <line x1="8.5" y1="8.5" x2="15.5" y2="8.5" />
          <line x1="8.5" y1="12" x2="13.5" y2="12" />
        </>
      );
  }
}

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
