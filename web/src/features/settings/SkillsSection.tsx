/**
 * The skills tab: what pi would advertise in this workspace, and the SKILL.md behind each row.
 *
 * The list is one call; a body is read only once its row is picked, because browsing a
 * workspace's skills never needs the text of all of them. Scan-level complaints arrive with
 * the list and are shown above it: they are usually the reason a directory the operator
 * expects is missing from the rows.
 */

import { type ReactElement, useCallback, useEffect, useState } from "react";
import type { SkillSource, SkillView } from "../../api/types.ts";
import { SvgIcon } from "../../primitives/index.ts";
import { useConsole } from "../../state/console-store.tsx";
import { CopyButton } from "../inspector/CopyButton.tsx";
import styles from "./SkillsSection.module.css";

type SkillsPayload = { skills: SkillView[]; problems: string[] };
type SkillFile = { path: string; text: string; bytes: number };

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

/** One spelling for a source, so the row badge and the detail line cannot disagree. */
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
	const [selected, setSelected] = useState<string | null>(null);
	const [file, setFile] = useState<SkillFile | null>(null);
	const [fileError, setFileError] = useState<string | null>(null);
	const [fileLoading, setFileLoading] = useState(false);

	const load = useCallback(async () => {
		setListError(null);
		try {
			const next = await listSkills();
			const grouped = groupSkills(next.skills);
			const ordered = [...grouped.agent, ...grouped.project];
			setPayload(next);
			// A reload keeps the row the operator was reading; only a vanished row falls back.
			setSelected((current) =>
				current !== null && ordered.some((skill) => skill.path === current) ? current : (ordered[0]?.path ?? null),
			);
		} catch (failure) {
			setListError(failure instanceof Error ? failure.message : "读取技能失败");
		}
	}, [listSkills]);

	useEffect(() => {
		void load();
	}, [load]);

	// The body of the selected row only: switching rows drops the old text instead of
	// painting it under a new heading while the next read is in flight.
	useEffect(() => {
		setFile(null);
		setFileError(null);
		if (selected === null) {
			setFileLoading(false);
			return;
		}
		let cancelled = false;
		setFileLoading(true);
		void readSkill(selected)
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
	}, [selected, readSkill]);

	if (listError !== null) {
		return (
			<div className={styles.section}>
				<p className={styles.errorText}>{listError}</p>
				<button type="button" className={styles.plainButton} onClick={() => void load()}>
					重试
				</button>
			</div>
		);
	}

	if (payload === null) return <p className={styles.empty}>正在读取技能…</p>;

	if (payload.skills.length === 0) {
		return (
			<div className={styles.section}>
				<ScanProblems problems={payload.problems} />
				<p className={styles.empty}>
					{"这个工作区没有技能：在 `<agent>/skills/` 或 `.pi/skills/` 里放一个带 SKILL.md 的目录"}
				</p>
			</div>
		);
	}

	const grouped = groupSkills(payload.skills);
	const rows = [...grouped.agent, ...grouped.project];
	const current = selected === null ? null : (rows.find((skill) => skill.path === selected) ?? null);

	return (
		<div className={styles.section}>
			<ScanProblems problems={payload.problems} />
			<div className={styles.split}>
				<ul className={styles.list} aria-label="技能列表">
					{rows.map((skill) => (
						<li key={skill.path}>
							<button
								type="button"
								className={styles.row}
								aria-current={skill.path === selected ? "true" : undefined}
								title={skill.problems.length > 0 ? skill.problems[0] : undefined}
								onClick={() => setSelected(skill.path)}
							>
								<SvgIcon name="book" size={13} className={styles.rowIcon} />
								<span className={styles.rowText}>
									<span className={styles.rowHead}>
										<span className={styles.rowName}>{skill.name}</span>
										<span className={styles.badge} data-source={skill.source}>
											{sourceLabel(skill.source)}
										</span>
										{skill.protected ? <span className={styles.gated}>受信任</span> : null}
										{skill.problems.length > 0 ? <span className={styles.problemDot} aria-hidden="true" /> : null}
									</span>
									<span className={styles.rowDescription}>
										{skill.description === "" ? "（没有描述）" : skill.description}
									</span>
								</span>
							</button>
						</li>
					))}
				</ul>

				<article className={styles.detail} aria-label="技能详情">
					{current === null ? (
						<p className={styles.empty}>选一个技能，这里显示它的 SKILL.md。</p>
					) : (
						<>
							<h3 className={styles.detailName}>{current.name}</h3>
							<p className={styles.detailDescription}>
								{current.description === "" ? "（没有描述：pi 不会向模型广告这个技能。）" : current.description}
							</p>
							<div className={styles.pathLine}>
								<span className={styles.pathText}>{current.path}</span>
								<CopyButton text={current.path} label="复制路径" />
							</div>
							<p className={styles.detailMeta}>
								{sourceLabel(current.source)} · {sizeOf(current.bytes)} · {whenOf(current.updatedAt)}
							</p>
							{current.protected ? (
								<p className={styles.warnLine}>受保护：项目没有受信任时 pi 跳过这个技能，只在信任后加载。</p>
							) : null}
							{current.problems.map((problem) => (
								<p key={problem} className={styles.warnLine}>
									{problem}
								</p>
							))}
							{fileError !== null ? (
								<p className={styles.errorText}>{fileError}</p>
							) : fileLoading ? (
								<p className={styles.empty}>正在读取文件…</p>
							) : file !== null ? (
								<pre className={styles.fileText}>{file.text}</pre>
							) : null}
						</>
					)}
				</article>
			</div>
		</div>
	);
}
