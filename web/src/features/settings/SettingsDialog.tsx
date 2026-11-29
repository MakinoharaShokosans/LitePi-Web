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

import { useEffect, useState } from "react";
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

export function SettingsDialog() {
	const { state, setSettingsOpen } = useConsole();
	const [section, setSection] = useState<SectionId>("session");

	// Reopening lands on the live pane: it is the only one that shows state at a glance.
	useEffect(() => {
		if (state.settingsOpen) setSection("session");
	}, [state.settingsOpen]);

	return (
		<BlueprintModal
			open={state.settingsOpen}
			onClose={() => setSettingsOpen(false)}
			title="设置"
			codeTag="SETTINGS"
			maxWidth={1040}
			// One size for all seven panes: the rail is the navigation, and a dialog that
			// re-measures itself on every click moves the next row out from under the pointer.
			height={720}
		>
			<div className={styles.shell}>
				<nav className={styles.rail} aria-label="设置分区">
					{SECTIONS.map((entry) => (
						<button
							key={entry.id}
							type="button"
							className={styles.railItem}
							data-active={section === entry.id}
							aria-current={section === entry.id ? "page" : undefined}
							onClick={() => setSection(entry.id)}
						>
							<SvgIcon name={entry.icon} size={13} />
							<span className={styles.railLabel}>{entry.label}</span>
							<span className={styles.railCode}>{entry.code}</span>
						</button>
					))}
				</nav>

				{/* Keyed so switching sections remounts the pane: a half-typed draft cannot
				    leak into the next subject, and each pane refetches its own files. */}
				<div className={styles.content} key={section}>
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
