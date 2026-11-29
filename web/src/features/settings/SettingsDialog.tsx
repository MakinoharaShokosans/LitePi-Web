/**
 * The settings dialog: one tab per mechanism, because what a save costs differs.
 *
 * 这个会话 talks to the running process and applies on the spot; 设置 writes the agent
 * directory's `settings.json`, which only a restarted pi reads; 项目 shows what the
 * directory carries and what project trust decides about it. Putting all three behind
 * one Save button would have to lie about at least two of them.
 */

import { useEffect, useState } from "react";
import { BlueprintModal } from "../../primitives/index.ts";
import { useConsole } from "../../state/console-store.tsx";
import { PiTab } from "./PiTab.tsx";
import { ProjectTab } from "./ProjectTab.tsx";
import { SessionTab } from "./SessionTab.tsx";
import styles from "./SettingsDialog.module.css";

const TABS = [
	{ id: "session", label: "这个会话", code: "LIVE" },
	{ id: "pi", label: "设置", code: "FILE" },
	{ id: "project", label: "项目", code: "READ" },
] as const;

type TabId = (typeof TABS)[number]["id"];

export function SettingsDialog() {
	const { state, setSettingsOpen } = useConsole();
	const [tab, setTab] = useState<TabId>("session");

	// Reopening lands on the live tab: that is the one with something to see on a glance.
	useEffect(() => {
		if (state.settingsOpen) setTab("session");
	}, [state.settingsOpen]);

	return (
		<BlueprintModal
			open={state.settingsOpen}
			onClose={() => setSettingsOpen(false)}
			title="设置"
			codeTag="SETTINGS"
			maxWidth={860}
			minHeight={420}
		>
			<div className={styles.tabs} role="tablist" aria-label="设置分区">
				{TABS.map((entry) => (
					<button
						key={entry.id}
						type="button"
						role="tab"
						aria-selected={tab === entry.id}
						data-active={tab === entry.id}
						className={styles.tab}
						onClick={() => setTab(entry.id)}
					>
						{entry.label}
						<span className={styles.tabCode}>{entry.code}</span>
					</button>
				))}
			</div>

			{/* Keyed so switching tabs remounts the pane: a half-typed name cannot leak across. */}
			<div className={styles.pane} key={tab} role="tabpanel">
				{tab === "session" ? <SessionTab /> : null}
				{tab === "pi" ? <PiTab /> : null}
				{tab === "project" ? <ProjectTab /> : null}
			</div>
		</BlueprintModal>
	);
}
