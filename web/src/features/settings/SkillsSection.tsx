/**
 * The skills tab: what pi would advertise in this workspace, and the SKILL.md behind a row.
 *
 * The list is one call, and it is the whole pane: a row already says what the skill is for,
 * so the pane never splits into a rail and a reading column. A row opens the modal that
 * describes it, and only then is its body read, because browsing a workspace's skills never
 * needs the text of all of them. Scan-level complaints arrive with the list and are shown
 * above it: they are usually the reason a directory the operator expects is missing.
 */

import { type ReactElement, useCallback, useEffect, useState } from "react";
import type { SkillSource, SkillView } from "../../api/types.ts";
import { BlueprintModal, EmptyHint } from "../../primitives/index.ts";
import { useConsole } from "../../state/console-store.tsx";
import { CopyButton } from "../../primitives/CopyButton.tsx";
import styles from "./SkillsSection.module.css";

type SkillsPayload = { skills: SkillView[]; problems: string[] };
type SkillFile = { path: string; text: string; bytes: number };

/** What both the row and the modal print when a skill has no description to advertise. */
const NO_DESCRIPTION = "（没有描述：pi 不会向模型广告这个技能。）";

/**
 * The two sources, in the order the pane paints them: the agent directory applies in every
 * project, so its skills read first. Inside a group, names decide, and equal names keep the
 * order the bridge listed them in.
 */
export function groupSkills(skills: SkillView[]): { agent: SkillView[]; project: SkillView[] } {
	const byName = (left: SkillView, right: SkillView): number => left.name.localeCompare(right.name);
	return {
		agent: skills.filter((skill) => skill.source === "agent").sort(byName),
		project: skills.filter((skill) => skill.source === "project").sort(byName),
	};
}

/**
 * The line under a skill's name. An empty description is a fact about the skill rather than
 * an absence: pi advertises nothing to the model, so the row says so instead of going blank.
 */
export function describeSkill(skill: SkillView): string {
	return skill.description === "" ? NO_DESCRIPTION : skill.description;
}

/** One spelling for a source, so the row badge and the modal line cannot disagree. */
function sourceLabel(source: SkillSource): string {
	return source === "agent" ? "agent" : "项目";
}

function sizeOf(bytes: number): string {
	return bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} KB`;
}

function whenOf(updatedAt: string | undefined): string {
	if (updatedAt === undefined) return "—";
	const at = new Date(updatedAt);
	if (Number.isNaN(at.getTime())) return "—";
	return `${at.toLocaleDateString("zh-CN")} ${at.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })}`;
}

/** Scan-level complaints: one block, above the list, where they explain the rows below. */
function ScanProblems({ problems }: { problems: string[] }): ReactElement | null {
	if (problems.length === 0) return null;
	return (
		<ul className={styles.problemList} aria-label="技能扫描问题">
			{problems.map((problem) => (
				<li key={problem}>{problem}</li>
			))}
		</ul>
	);
}

export function SkillsSection(): ReactElement {
	const { skills: listSkills, skill: readSkill } = useConsole();
	const [payload, setPayload] = useState<SkillsPayload | null>(null);
	const [listError, setListError] = useState<string | null>(null);
	/** The open row: the modal is closed when this is null. */
	const [openedPath, setOpenedPath] = useState<string | null>(null);
	const [file, setFile] = useState<SkillFile | null>(null);
	const [fileError, setFileError] = useState<string | null>(null);
	const [fileLoading, setFileLoading] = useState(false);

	const load = useCallback(async () => {
		setListError(null);
		try {
			const next = await listSkills();
			setPayload(next);
			// A reload keeps the open row; a row that vanished takes its modal down with it,
			// rather than leaving the previous skill's body under a heading that is gone.
			setOpenedPath((current) =>
				current !== null && next.skills.some((skill) => skill.path === current) ? current : null,
			);
		} catch (failure) {
			setListError(failure instanceof Error ? failure.message : "读取技能失败");
			setOpenedPath(null);
		}
	}, [listSkills]);

	useEffect(() => {
		void load();
	}, [load]);

	// The body of the open row only: opening another row drops the old text instead of
	// painting it under a new heading while the next read is in flight.
	useEffect(() => {
		setFile(null);
		setFileError(null);
		if (openedPath === null) {
			setFileLoading(false);
			return;
		}
		let cancelled = false;
		setFileLoading(true);
		void readSkill(openedPath)
			.then((read) => {
				if (!cancelled) setFile(read);
			})
			.catch((failure: unknown) => {
				if (!cancelled) setFileError(failure instanceof Error ? failure.message : "读取技能文件失败");
			})
			.finally(() => {
				if (!cancelled) setFileLoading(false);
			});
		return () => {
			cancelled = true;
		};
	}, [openedPath, readSkill]);

	if (listError !== null) {
		return (
			<div className={styles.section}>
				<div className={styles.centred}>
					<p className={styles.errorText}>{listError}</p>
					<button type="button" className={styles.plainButton} onClick={() => void load()}>
						重试
					</button>
				</div>
			</div>
		);
	}

	if (payload === null) {
		return (
			<div className={styles.section}>
				<div className={styles.centred}>
					<p className={styles.stateText}>正在读取技能…</p>
				</div>
			</div>
		);
	}

	if (payload.skills.length === 0) {
		return (
			<div className={styles.section}>
				<ScanProblems problems={payload.problems} />
				<EmptyHint
					icon="book"
					title="这个工作区没有技能"
					hint="建一个目录，里面放一个 SKILL.md：每个项目都生效的放 `<agent>/skills/`，只给这个项目用的放 `.pi/skills/`。"
				/>
			</div>
		);
	}

	const grouped = groupSkills(payload.skills);
	const rows = [...grouped.agent, ...grouped.project];
	const shown = openedPath === null ? null : (rows.find((skill) => skill.path === openedPath) ?? null);

	return (
		<div className={styles.section}>
			<ScanProblems problems={payload.problems} />

			<ul className={styles.list} aria-label="技能列表">
				{rows.map((skill) => (
					<li key={skill.path}>
						<button
							type="button"
							className={styles.row}
							aria-haspopup="dialog"
							title={skill.problems.length > 0 ? skill.problems[0] : undefined}
							onClick={() => setOpenedPath(skill.path)}
						>
							<span className={styles.rowText}>
								<span className={styles.rowHead}>
									<span className={styles.rowName}>{skill.name}</span>
									<span className={styles.badge} data-source={skill.source}>
										{sourceLabel(skill.source)}
									</span>
									{skill.protected ? <span className={styles.gated}>受信任</span> : null}
									{skill.problems.length > 0 ? <span className={styles.problemDot} aria-hidden="true" /> : null}
								</span>
								<span className={styles.rowDescription}>{describeSkill(skill)}</span>
							</span>
							<svg
								className={styles.rowChevron}
								width={14}
								height={14}
								viewBox="0 0 24 24"
								fill="none"
								stroke="currentColor"
								strokeWidth={1.75}
								strokeLinecap="round"
								strokeLinejoin="round"
								aria-hidden="true"
							>
								<polyline points="9 18 15 12 9 6" />
							</svg>
						</button>
					</li>
				))}
			</ul>

			<BlueprintModal
				open={shown !== null}
				onClose={() => setOpenedPath(null)}
				title={shown?.name ?? ""}
				codeTag="SKILL"
				maxWidth={720}
				height={560}
			>
				{shown === null ? null : (
					<div className={styles.modalBody}>
						<p className={styles.description}>{describeSkill(shown)}</p>

						<div className={styles.pathLine}>
							<span className={styles.pathText}>{shown.path}</span>
							<CopyButton text={shown.path} label="复制路径" />
						</div>

						<p className={styles.metaLine}>
							{sourceLabel(shown.source)} · {sizeOf(shown.bytes)} · {whenOf(shown.updatedAt)}
						</p>

						{shown.protected ? (
							<p className={styles.warnLine}>受保护：项目没有受信任时 pi 跳过这个技能，只在信任后加载。</p>
						) : null}

						{shown.problems.map((problem) => (
							<p key={problem} className={styles.warnLine}>
								{problem}
							</p>
						))}

						{fileError !== null ? (
							<p className={styles.errorText}>{fileError}</p>
						) : fileLoading ? (
							<p className={styles.stateText}>正在读取文件…</p>
						) : file !== null ? (
							<pre className={styles.fileText} tabIndex={0} role="region" aria-label="SKILL.md">
								{file.text}
							</pre>
						) : null}
					</div>
				)}
			</BlueprintModal>
		</div>
	);
}
