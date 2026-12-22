/* The project pane lists project-scoped files. MCP declarations and trust state live in their
   own settings pane, so this view stays focused on the files in the selected workspace. */

import { useCallback, useEffect, useState } from "react";
import type { ProjectConfigSnapshot, ProjectFileView } from "../../../api/types.ts";
import { formatBytes, formatDateTime } from "../../../format/index.ts";
import { EmptyHint } from "../../../primitives/index.ts";
import { CopyButton } from "../../../primitives/forms/CopyButton.tsx";
import { useConsole } from "../../../state/console-store.tsx";
import styles from "./ProjectPane.module.css";
import fileStyles from "./ProjectPaneFiles.module.css";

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
	return formatBytes(file.bytes);
}

/** When the file was last written, in the console's one date shape; empty when pi has none. */
export function whenOf(file: ProjectFileView): string {
	return formatDateTime(file.updatedAt);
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

export function projectFiles(files: ProjectFileView[]): ProjectFileView[] {
	return files.filter((file) => file.path !== ".pi/mcp.json");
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

	return (
		<div className={fileStyles.fileTable}>
			<div className={fileStyles.fileHead} aria-hidden="true">
				<span>文件</span>
				<span>大小 · 更新</span>
			</div>
			{files.map((file) => {
				const meta = fileMeta(file);
				const readable = onRead !== undefined && file.exists && file.entries === undefined;
				return (
					<div
						key={file.path}
						className={fileStyles.fileRow}
						data-missing={!file.exists}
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

	const project = projectFiles(snapshot.files);

	return (
		<div className={styles.tabBody}>
			<div className={styles.paneHead}>
				<span className={styles.rootPath}>{snapshot.cwd}</span>
				<CopyButton text={snapshot.cwd} label="复制根路径" />
			</div>

			<section className={styles.group}>
				<h3 className={styles.groupTitle}>项目文件</h3>
				{project.length === 0 ? (
					<EmptyHint
						icon="folder"
						title="没有项目文件"
					/>
				) : (
					<FileTable files={project} onRead={(file) => void show(file)} />
				)}
			</section>

			{previewError !== null ? <p className={styles.errorText}>{previewError}</p> : null}
			{preview !== null ? (
				<section className={styles.group}>
					<h3 className={styles.groupTitle}>{preview.path}</h3>
					<pre className={styles.preview}>{preview.text}</pre>
				</section>
			) : null}
		</div>
	);
}
