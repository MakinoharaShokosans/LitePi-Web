/**
 * The third tab: what this directory carries for pi, and whether pi is allowed to load it.
 *
 * Read-only on purpose. Project files decide what code runs on the operator's machine, so
 * the dialog shows exactly what pi would see and leaves the editing to an editor; the only
 * writable project file (`.pi/settings.json`) is reached through 设置 with `scope=project`'s
 * twin rules, not by a second editing surface here.
 */

import { useCallback, useEffect, useState } from "react";
import type { ProjectConfigSnapshot, ProjectFileView } from "../../api/types.ts";
import { CopyButton } from "../inspector/CopyButton.tsx";
import { useConsole } from "../../state/console-store.tsx";
import styles from "./SettingsDialog.module.css";

const TRUST_TEXT: Record<ProjectConfigSnapshot["trust"], { label: string; detail: string }> = {
	trusted: { label: "已信任", detail: "pi 会加载这个目录的 .pi 设置、MCP 服务器和扩展。" },
	declined: { label: "已拒绝", detail: "pi 跳过这个目录的受保护资源，只读 AGENTS.md 这类上下文文件。" },
	undecided: { label: "未决定", detail: "没有保存过的决定：交互模式下 pi 会问，控制台里则按默认策略跳过。" },
};

function sizeOf(file: ProjectFileView): string {
	if (!file.exists) return "—";
	if (file.entries !== undefined) return `${file.entries} 项`;
	if (file.bytes === undefined) return "…";
	return file.bytes < 1024 ? `${file.bytes} B` : `${(file.bytes / 1024).toFixed(1)} KB`;
}

function whenOf(file: ProjectFileView): string {
	if (file.updatedAt === undefined) return "";
	const at = new Date(file.updatedAt);
	return `${at.toLocaleDateString("zh-CN")} ${at.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })}`;
}

export function ProjectTab() {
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

	if (snapshot === null) return <p className={styles.empty}>正在读取项目配置…</p>;

	const trust = TRUST_TEXT[snapshot.trust];

	return (
		<div className={styles.tabBody}>
			<section className={styles.group}>
				<h3 className={styles.groupTitle}>信任</h3>
				<div className={styles.row}>
					<div className={styles.rowText}>
						<span className={styles.rowLabel}>
							<span className={styles.badge} data-state={snapshot.trust}>
								{trust.label}
							</span>
							{snapshot.cwd}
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
				{snapshot.files.map((file) => (
					<div key={file.path} className={styles.fileRow} data-missing={!file.exists}>
						<span className={styles.fileName}>{file.path}</span>
						<span className={styles.fileMeta}>
							{sizeOf(file)}
							{file.protected ? " · 受保护" : ""}
						</span>
						<span className={styles.fileWhen}>{whenOf(file)}</span>
						{file.exists && file.entries === undefined ? (
							<button type="button" className={styles.linkButton} onClick={() => void show(file)}>
								查看
							</button>
						) : null}
						<CopyButton text={file.absolutePath} label="复制路径" />
					</div>
				))}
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
					<p className={styles.footnote}>两处 mcp.json 都没有声明服务器。</p>
				) : (
					snapshot.mcp.map((server) => (
						<div key={`${server.source}:${server.name}`} className={styles.fileRow}>
							<span className={styles.fileName}>
								<span className={styles.badge} data-state={server.loaded ? "trusted" : "declined"}>
									{server.loaded ? "加载" : "不加载"}
								</span>
								{server.name}
							</span>
							<span className={styles.fileMeta}>{server.source === "agent" ? "用户级" : "项目级"}</span>
							<span className={styles.fileWhen}>{server.command ?? server.url ?? server.transport}</span>
							{server.problems.length > 0 ? <span className={styles.fileWhen}>{server.problems.join("；")}</span> : null}
						</div>
					))
				)}
			</section>

			<section className={styles.group}>
				<h3 className={styles.groupTitle}>全局提示词与资源</h3>
				{snapshot.agentFiles.map((file) => (
					<div key={file.path} className={styles.fileRow} data-missing={!file.exists}>
						<span className={styles.fileName}>{file.path}</span>
						<span className={styles.fileMeta}>{sizeOf(file)}</span>
						<span className={styles.fileWhen}>{whenOf(file)}</span>
						<CopyButton text={file.absolutePath} label="复制路径" />
					</div>
				))}
			</section>

			<p className={styles.footnote}>
				这一页只读。改项目配置请用编辑器；改完重开 pi 才会重新读取，控制台不做隐式重载。
			</p>
		</div>
	);
}
