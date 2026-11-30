/**
 * The settings dialog: a rail of subjects, one pane each, and the cost of a save written
 * into the subject rather than into a button.
 *
 * 会话 talks to the running process and applies on the spot; Skills, MCP and API 端点 read
 * the files pi reads at startup, and the endpoint half writes three leaves of `settings.json`
 * and nothing else; 外观 is this browser only; 项目 shows what the directory carries and what
 * project trust decides about it; 账户 holds the door out. A single Save across all of it
 * would have to lie about at least three of those, which is why there is no single Save.
 *
 * There is deliberately no field-by-field editor for the whole of `settings.json`: forty
 * fields, of which an operator changes maybe three, is a table nobody reads. What pi accepts
 * is documented in pi; what this console writes is the default model.
 */

import { useEffect, useRef, useState } from "react";
import { BlueprintModal, SvgIcon } from "../../primitives/index.ts";
import type { SvgIconName } from "../../primitives/index.ts";
import { useConsole } from "../../state/console-store.tsx";
import { AppearanceSection } from "./AppearanceSection.tsx";
import { AccountSection } from "./AccountSection.tsx";
import { EndpointsSection } from "./EndpointsSection.tsx";
import { McpSection } from "./McpSection.tsx";
import { ProjectTab } from "./ProjectTab.tsx";
import { SessionTab } from "./SessionTab.tsx";
import { SkillsSection } from "./SkillsSection.tsx";
import styles from "./SettingsDialog.module.css";

const SECTIONS = [
	{ id: "session", label: "会话", icon: "terminal", code: "LIVE" },
	{ id: "skills", label: "Skills", icon: "book", code: "LIST" },
	{ id: "mcp", label: "MCP", icon: "plug", code: "LIST" },
	{ id: "endpoints", label: "API 端点", icon: "chip", code: "FILE" },
	{ id: "appearance", label: "外观", icon: "image", code: "LOCAL" },
	{ id: "project", label: "项目", icon: "folder", code: "READ" },
	{ id: "account", label: "账户", icon: "shield", code: "AUTH" },
] as const satisfies readonly { id: string; label: string; icon: SvgIconName; code: string }[];

type SectionId = (typeof SECTIONS)[number]["id"];

/**
 * Keys a list of tabs answers to, per the pattern: ↑/↓ and Home/End move the selection and
 * the focused row together. Without this the rail was seven buttons in the tab order and a
 * keyboard user had to Tab through all of them to reach the pane.
 */
function tabMove(event: React.KeyboardEvent<HTMLDivElement>, index: number): number | null {
	if (event.key === "ArrowDown") return (index + 1) % SECTIONS.length;
	if (event.key === "ArrowUp") return (index - 1 + SECTIONS.length) % SECTIONS.length;
	if (event.key === "Home") return 0;
	if (event.key === "End") return SECTIONS.length - 1;
	return null;
}

export function SettingsDialog() {
	const { state, setSettingsOpen } = useConsole();
	const [section, setSection] = useState<SectionId>("session");
	const railRef = useRef<HTMLDivElement>(null);

	const onRailKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
		const index = SECTIONS.findIndex((entry) => entry.id === section);
		const next = tabMove(event, index);
		if (next === null) return;
		event.preventDefault();
		setSection(SECTIONS[next].id);
		// Selection and focus move as one: a roving tabindex would otherwise leave focus on a
		// row that is no longer the selected one.
		const rail = railRef.current;
		const target = rail?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next];
		target?.focus();
	};

	// Reopening lands on the live pane: it is the only one that shows state at a glance.
	useEffect(() => {
		if (state.settingsOpen) setSection("session");
	}, [state.settingsOpen]);

	const currentSection = SECTIONS.find((entry) => entry.id === section) ?? SECTIONS[0];

	return (
		<BlueprintModal
			open={state.settingsOpen}
			onClose={() => setSettingsOpen(false)}
			title="设置"
			codeTag="SETTINGS"
			maxWidth={1000}
			height={680}
		>
			<div className={styles.shell}>
				{/* The rail is a tablist, not a nav: it swaps one pane inside one sheet, and
				    `aria-current="page"` would have described seven documents. */}
				<div
					ref={railRef}
					className={styles.rail}
					role="tablist"
					aria-label="设置分区"
					aria-orientation="vertical"
					onKeyDown={onRailKeyDown}
				>
					{SECTIONS.map((entry) => (
						<button
							key={entry.id}
							type="button"
							role="tab"
							id={`settings-tab-${entry.id}`}
							aria-selected={section === entry.id}
							aria-controls={`settings-pane-${entry.id}`}
							tabIndex={section === entry.id ? 0 : -1}
							className={styles.railItem}
							data-active={section === entry.id}
							onClick={() => setSection(entry.id)}
						>
							<SvgIcon name={entry.icon} size={14} />
							<span className={styles.railLabel}>{entry.label}</span>
							<span className={styles.railCode}>{entry.code}</span>
						</button>
					))}
				</div>

				{/* Keyed so switching sections remounts the pane: a half-typed draft cannot
				    leak into the next subject, and each pane refetches its own files. */}
				<div
					className={styles.content}
					key={section}
					role="tabpanel"
					id={`settings-pane-${section}`}
					aria-labelledby={`settings-tab-${section}`}
				>
					<div className={styles.paneHeader}>
						<div className={styles.paneHeaderTop}>
							<h3 className={styles.paneTitle}>{currentSection.label}</h3>
							<span className={styles.paneCode}>{currentSection.code}</span>
						</div>
						<svg
							className={styles.draftingRule}
							viewBox="0 0 800 10"
							preserveAspectRatio="none"
							aria-hidden="true"
						>
							<path className={styles.draftingTick} d="M 4 1 V 9 M 0 5 H 8" />
							<line className={styles.draftingLine} x1="12" y1="5" x2="800" y2="5" />
						</svg>
					</div>
					{section === "session" ? <SessionTab /> : null}
					{section === "skills" ? <SkillsSection /> : null}
					{section === "mcp" ? <McpSection /> : null}
					{section === "endpoints" ? <EndpointsSection /> : null}
					{section === "appearance" ? <AppearanceSection /> : null}
					{section === "project" ? <ProjectTab /> : null}
					{section === "account" ? <AccountSection /> : null}
				</div>
			</div>
		</BlueprintModal>
	);
}
