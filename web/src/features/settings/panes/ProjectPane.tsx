/**
 * The third tab: what this directory carries for pi, and whether pi is allowed to load it.
 *
 * Read-only on purpose. Project files decide what code runs on the operator's machine, so
 * the dialog shows exactly what pi would see and leaves the editing to an editor; the only
 * writable project file (`.pi/settings.json`) is reached through 设置 with `scope=project`'s
 * twin rules, not by a second editing surface here.
 *
 * Both inventories are tables of one path and one meta column, because a size column and a
 * date column handed every absent file two dashes in two places. 受保护 is a mark on the row
 * with one legend under the header, because it was one sentence printed on twelve rows. And
 * a copy of a row's path is not a permanent fixture: it belongs to the row the pointer or
 * the keyboard is on, while the directory itself is copied once at the top of the pane.
 */

import { useCallback, useEffect, useState } from "react";
import type { ProjectConfigSnapshot, ProjectFileView } from "../../../api/types.ts";
import { EmptyHint } from "../../../primitives/index.ts";
import { CopyButton } from "../../../primitives/forms/CopyButton.tsx";
import { useConsole } from "../../../state/console-store.tsx";
import styles from "./ProjectPane.module.css";
import fileStyles from "./ProjectPaneFiles.module.css";

const TRUST_TEXT: Record<ProjectConfigSnapshot["trust"], { label: string; detail: string }> = {
	trusted: { label: "已信任", detail: "pi 会加载这个目录的 .pi 设置、MCP 服务器和扩展。" },
	declined: { label: "已拒绝", detail: "pi 跳过这个目录的受保护资源，只读 AGENTS.md 这类上下文文件。" },
	undecided: { label: "未决定", detail: "没有保存过的决定：交互模式下 pi 会问，控制台里则按默认策略跳过。" },
};

/** The one spelling for "not set", so an absent value cannot look like four different things. */
export function emptyValue(): string {
	return "—";
}

/** What a file weighs: a size, a directory's count, or the dash when there is no file. */
export function sizeOf(file: ProjectFileView): string {
	if (!file.exists) return emptyValue();
	if (file.entries !== undefined) return `${file.entries} 项`;
	// A file that exists but was not sized has nothing to report; "—" beats a made-up number.
	if (file.bytes === undefined) return emptyValue();
	return file.bytes < 1024 ? `${file.bytes} B` : `${(file.bytes / 1024).toFixed(1)} KB`;
}

/** When the file was last written, in the console's one date shape; empty when pi has none. */
export function whenOf(file: ProjectFileView): string {
	if (file.updatedAt === undefined) return "";
	const at = new Date(file.updatedAt);
	if (Number.isNaN(at.getTime())) return "";
	return `${at.toLocaleDateString("zh-CN")} ${at.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })}`;
}

/**
 * The row's one meta column. Size and mtime used to be a column each, so an absent file
 * printed two dashes a few pixels apart; whichever parts exist are joined, and a row with
 * neither prints the dash once.
 */
export function fileMeta(file: ProjectFileView): string {
	const parts = [sizeOf(file), whenOf(file)].filter((part) => part !== "" && part !== emptyValue());
	return parts.length === 0 ? emptyValue() : parts.join(" · ");
}

/**
 * The snapshot's two inventories, in the order the pane paints them: what `.pi` holds for
 * this directory, then what the agent directory adds to every directory. A row never carries
 * its own source, so the split is the snapshot's two lists rather than a field on a row.
 */
export function groupFiles(snapshot: Pick<ProjectConfigSnapshot, "files" | "agentFiles">): {
	project: ProjectFileView[];
	agent: ProjectFileView[];
} {
	return { project: [...snapshot.files], agent: [...snapshot.agentFiles] };
}

/**
 * The legend for the mark on a protected row, printed once per table. pi reads nothing under
 * `.pi/` until the directory is trusted, which is the reason the mark exists; a table with
 * no protected row has no mark to explain and gets no line.
 */
export function describeProtection(files: ProjectFileView[]): string | null {
	if (!files.some((file) => file.protected)) return null;
	return "左侧有竖线的文件受保护：pi 会跳过它们，直到这个目录被信任。";
}

/**
 * One inventory as a table. Both callers pass these tracks, so a path, a size and a row's
 * height are the same in both tables; the actions are taken out of the flow, so a row is as
 * tall as its text and not as tall as the copy control it can reveal.
 */
function FileTable({
	files,
	onRead,
}: {
	files: ProjectFileView[];
	onRead?: (file: ProjectFileView) => void;
}) {
	const legend = describeProtection(files);

	return (
		<div className={fileStyles.fileTable}>
			<div className={fileStyles.fileHead} aria-hidden="true">
				<span>文件</span>
				<span>大小 · 更新</span>
			</div>

			{legend === null ? null : <p className={fileStyles.protectedNote}>{legend}</p>}

			{files.map((file) => {
				const meta = fileMeta(file);
				const readable = onRead !== undefined && file.exists && file.entries === undefined;
				return (
					<div
						key={file.path}
						className={fileStyles.fileRow}
						data-missing={!file.exists}
						data-protected={file.protected}
					>
						<span className={fileStyles.fileName}>{file.path}</span>
						<span className={fileStyles.fileMeta} data-empty={meta === emptyValue()}>
							{meta}
						</span>
						<span className={fileStyles.fileActions}>
							{readable ? (
								<button type="button" className={fileStyles.linkButton} onClick={() => onRead?.(file)}>
									查看
								</button>
							) : null}
							<span className={fileStyles.rowCopy}>
								<CopyButton text={file.absolutePath} label="复制路径" />
							</span>
						</span>
					</div>
				);
			})}
		</div>
	);
}

export function ProjectPane() {
	const { projectConfig, projectFile } = useConsole();
	const [snapshot, setSnapshot] = useState<ProjectConfigSnapshot | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [preview, setPreview] = useState<{ path: string; text: string } | null>(null);
	const [previewError, setPreviewError] = useState<string | null>(null);

	const load = useCallback(async () => {
		try {
			setSnapshot(await projectConfig());
			setError(null);
		} catch (failure) {
			setError(failure instanceof Error ? failure.message : "读取项目配置失败");
		}
	}, [projectConfig]);

	useEffect(() => {
		void load();
	}, [load]);

	const show = async (file: ProjectFileView) => {
		setPreviewError(null);
		try {
			const read = await projectFile(file.path);
			setPreview({ path: file.path, text: read.text });
		} catch (failure) {
			setPreview(null);
			setPreviewError(failure instanceof Error ? failure.message : "读取失败");
		}
	};

	if (error !== null) {
		return (
			<div className={styles.tabBody}>
				<p className={styles.errorText}>{error}</p>
				<button type="button" className={styles.plainButton} onClick={() => void load()}>
					重试
				</button>
			</div>
		);
	}

	if (snapshot === null) return <p className={styles.state}>正在读取项目配置…</p>;

	const trust = TRUST_TEXT[snapshot.trust];
	const { project, agent } = groupFiles(snapshot);

	return (
		<div className={styles.tabBody}>
			{/* Every path below is relative to this one, so the directory and its copy control
			    sit above all four sections rather than inside any of them. */}
			<div className={styles.paneHead}>
				<span className={styles.rootPath}>{snapshot.cwd}</span>
				<CopyButton text={snapshot.cwd} label="复制根路径" />
			</div>

			<section className={styles.group}>
				<h3 className={styles.groupTitle}>信任</h3>
				<div className={styles.row}>
					<div className={styles.rowText}>
						<span className={styles.rowLabel}>
							<span className={styles.badge} data-state={snapshot.trust}>
								{trust.label}
							</span>
						</span>
						<span className={styles.rowHint}>{trust.detail}</span>
					</div>
					<CopyButton text={snapshot.trustFile} label="复制 trust.json 路径" />
				</div>
			</section>

			{snapshot.problems.length > 0 ? (
				<ul className={styles.problemList}>
					{snapshot.problems.map((problem) => (
						<li key={problem}>{problem}</li>
					))}
				</ul>
			) : null}

			<section className={styles.group}>
				<h3 className={styles.groupTitle}>项目文件</h3>
				{project.length === 0 ? (
					<EmptyHint
						icon="folder"
						title="没有项目文件"
						hint=".pi/ 里还没有 pi 会读的文件：放一个 settings.json 或 SYSTEM.md 进去，重启 pi 后才会读到。"
					/>
				) : (
					<FileTable files={project} onRead={(file) => void show(file)} />
				)}
			</section>

			{previewError !== null ? <p className={styles.errorText}>{previewError}</p> : null}
			{preview !== null ? (
				<section className={styles.group}>
					<h3 className={styles.groupTitle}>{preview.path}（只读）</h3>
					<pre className={styles.preview}>{preview.text}</pre>
				</section>
			) : null}

			<section className={styles.group}>
				<h3 className={styles.groupTitle}>MCP 服务器</h3>
				{snapshot.mcp.length === 0 ? (
					<p className={styles.emptyNote}>两处 mcp.json 都没有声明服务器。</p>
				) : (
					snapshot.mcp.map((server) => (
						<div key={`${server.source}:${server.name}`} className={fileStyles.serverRow}>
							<span className={fileStyles.fileName}>
								<span className={styles.badge} data-state={server.loaded ? "trusted" : "declined"}>
									{server.loaded ? "加载" : "不加载"}
								</span>
								{server.name}
							</span>
							<span className={fileStyles.fileMeta}>{server.source === "agent" ? "用户级" : "项目级"}</span>
							<span className={fileStyles.serverLine}>{server.command ?? server.url ?? server.transport}</span>
							{server.problems.length > 0 ? (
								<span className={fileStyles.serverLine}>{server.problems.join("；")}</span>
							) : null}
						</div>
					))
				)}
			</section>

			<section className={styles.group}>
				<h3 className={styles.groupTitle}>全局提示词与资源</h3>
				{agent.length === 0 ? (
					<EmptyHint
						icon="folder"
						title="没有全局资源"
						hint="agent 目录里没有 prompts/ 这类文件：放一个进去，每个项目都会读到。"
					/>
				) : (
					<FileTable files={agent} />
				)}
			</section>

			<p className={styles.footnote}>
				这一页只读。改项目配置请用编辑器；改完重开 pi 才会重新读取，控制台不做隐式重载。
			</p>
		</div>
	);
}
