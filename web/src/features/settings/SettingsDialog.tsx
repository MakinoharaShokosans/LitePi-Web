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
import { BlueprintModal, SvgIcon, useLeadTip } from "../../primitives/index.ts";
import type { SvgIconName } from "../../primitives/index.ts";
import { useConsole } from "../../state/console-store.tsx";
import { AppearancePane } from "./panes/AppearancePane.tsx";
import { AccountPane } from "./panes/AccountPane.tsx";
import { EndpointsPane } from "./panes/EndpointsPane.tsx";
import { McpPane } from "./panes/McpPane.tsx";
import { ProjectPane } from "./panes/ProjectPane.tsx";
import { SessionPane } from "./panes/SessionPane.tsx";
import { SkillsPane } from "./panes/SkillsPane.tsx";
import styles from "./SettingsDialog.module.css";

const SECTIONS = [
	{ id: "session", label: "会话", icon: "terminal", hint: "运行中的偏好", detail: "立即作用于当前 Pi 进程；进程结束后会重置" },
	{ id: "skills", label: "Skills", icon: "book", hint: "Pi 可调用的能力", detail: "查看当前项目与 agent 目录中的技能" },
	{ id: "mcp", label: "MCP", icon: "plug", hint: "外部服务连接", detail: "查看已配置服务和连接状态" },
	{ id: "endpoints", label: "API 端点", icon: "chip", hint: "模型连接参数", detail: "保存到 agent 配置，Pi 重启后读取" },
	{ id: "appearance", label: "外观", icon: "image", hint: "仅此浏览器", detail: "主题只保存在当前浏览器" },
	{ id: "project", label: "项目", icon: "folder", hint: "当前工作区", detail: "浏览项目文件，不修改项目内容" },
	{ id: "account", label: "账户", icon: "shield", hint: "Bridge 登录", detail: "管理此 Bridge 的登录状态" },
] as const satisfies readonly { id: string; label: string; icon: SvgIconName; hint: string; detail: string }[];

type SectionId = (typeof SECTIONS)[number]["id"];

function SectionTab({ entry, active, tabIndex, onClick }: {
	entry: (typeof SECTIONS)[number];
	active: boolean;
	tabIndex: number;
	onClick: () => void;
}) {
	const tip = useLeadTip(entry.label, undefined, entry.detail);
	return (
		<button
			type="button"
			role="tab"
			id={`settings-tab-${entry.id}`}
			aria-selected={active}
			aria-controls={`settings-pane-${entry.id}`}
			tabIndex={tabIndex}
			className={styles.railItem}
			data-active={active}
			onClick={onClick}
			{...tip}
		>
			<SvgIcon name={entry.icon} size={16} />
			<span className={styles.railLabel}>{entry.label}</span>
			<span className={styles.railHint}>{entry.hint}</span>
		</button>
	);
}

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

	return (
		<BlueprintModal
			open={state.settingsOpen}
			onClose={() => setSettingsOpen(false)}
			title="设置"
			codeTag="SETTINGS"
			maxWidth={1000}
			height={680}
		>
			<div className={styles.shell} data-lead-tip="allow">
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
						<SectionTab
							key={entry.id}
							entry={entry}
							active={section === entry.id}
							tabIndex={section === entry.id ? 0 : -1}
							onClick={() => setSection(entry.id)}
						/>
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
					{/* The rail already names the pane. A title here repeated it at twice the size,
					    with a drafting rule under the repetition. */}
					{section === "session" ? <SessionPane /> : null}
					{section === "skills" ? <SkillsPane /> : null}
					{section === "mcp" ? <McpPane /> : null}
					{section === "endpoints" ? <EndpointsPane /> : null}
					{section === "appearance" ? <AppearancePane /> : null}
					{section === "project" ? <ProjectPane /> : null}
					{section === "account" ? <AccountPane /> : null}
				</div>
			</div>
		</BlueprintModal>
	);
}
