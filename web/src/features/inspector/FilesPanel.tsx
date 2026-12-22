/**
 * The workspace tree: what is in the project, and a way to point a prompt at it.
 *
 * The data is the same bounded walk the composer's `@` menu uses (`GET /api/files`), so
 * build and VCS directories are already skipped and the list is capped. A directory is a
 * disclosure; a file appends its `@path` reference to the composer instead of opening an
 * editor this console does not have.
 */

import { type ReactNode, useEffect, useMemo, useState } from "react";
import type { FileEntry } from "../../api/types.ts";
import { SvgIcon, useLeadTip } from "../../primitives/index.ts";
import { useConsole } from "../../state/console-store.tsx";
import { CopyButton } from "../../primitives/forms/CopyButton.tsx";
import styles from "./InspectorDrawer.module.css";

/** A filter that matches more than this is an index, not a list to click through. */
const MAX_MATCHES = 200;

export interface TreeNode {
	name: string;
	/** Workspace-relative path; also the Map key while the tree is built. */
	path: string;
	dir: boolean;
	children: TreeNode[];
}

/** Directories first, then names, so the tree reads the way a file manager does. */
function sortTree(nodes: TreeNode[]): void {
	nodes.sort((left, right) => {
		if (left.dir !== right.dir) return left.dir ? -1 : 1;
		return left.name.localeCompare(right.name);
	});
	for (const node of nodes) {
		if (node.dir) sortTree(node.children);
	}
}

/**
 * Builds the tree from the flat listing.
 *
 * The bridge lists a directory before its children, but a listing can still name a child
 * whose parent is not in it (a truncated walk, or a page that starts mid-tree), so the
 * parent chain is synthesized rather than dropping the child at the root. A directory the
 * walk later names is filled in, never duplicated.
 */
export function buildTree(files: FileEntry[]): TreeNode[] {
	const root: TreeNode = { name: "", path: "", dir: true, children: [] };
	const byPath = new Map<string, TreeNode>([["", root]]);

	/** The directory at `path`, creating every missing ancestor on the way down. */
	const dirAt = (path: string): TreeNode => {
		const existing = byPath.get(path);
		if (existing !== undefined) return existing;
		const slash = path.lastIndexOf("/");
		const node: TreeNode = {
			name: slash === -1 ? path : path.slice(slash + 1),
			path,
			dir: true,
			children: [],
		};
		byPath.set(path, node);
		dirAt(slash === -1 ? "" : path.slice(0, slash)).children.push(node);
		return node;
	};

	for (const entry of files) {
		const slash = entry.path.lastIndexOf("/");
		const parent = dirAt(slash === -1 ? "" : entry.path.slice(0, slash));
		const existing = byPath.get(entry.path);
		if (existing !== undefined) {
			// Synthesized as an ancestor before the walk named it: it is already in the tree.
			existing.dir = entry.isDir;
			continue;
		}
		const node: TreeNode = {
			name: slash === -1 ? entry.path : entry.path.slice(slash + 1),
			path: entry.path,
			dir: entry.isDir,
			children: [],
		};
		byPath.set(entry.path, node);
		parent.children.push(node);
	}

	sortTree(root.children);
	return root.children;
}

export function FilesPanel() {
	const { state, listFiles, setDraft, openFolder } = useConsole();
	const cwd = state.project?.cwd ?? null;
	const [listing, setListing] = useState<{ files: FileEntry[]; truncated: boolean } | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [query, setQuery] = useState("");
	const [expanded, setExpanded] = useState<readonly string[]>([]);
	const referenceTip = useLeadTip("把 @路径 写进输入框");
	const openFolderTip = useLeadTip("在系统文件管理器中打开项目");
	const [openError, setOpenError] = useState<string | null>(null);

	// Opening the panel is the refresh: a tree painted an hour ago is not what the agent
	// just changed. Switching projects drops the expansion, since no path survives it.
	useEffect(() => {
		setListing(null);
		setError(null);
		setOpenError(null);
		setExpanded([]);
		setQuery("");
		if (cwd === null) return;
		let cancelled = false;
		void listFiles()
			.then((result) => {
				if (!cancelled) setListing(result);
			})
			.catch((failure: unknown) => {
				if (!cancelled) setError(failure instanceof Error ? failure.message : "读取目录失败");
			});
		return () => {
			cancelled = true;
		};
	}, [cwd, listFiles]);

	const tree = useMemo(() => (listing === null ? [] : buildTree(listing.files)), [listing]);
	const needle = query.trim().toLowerCase();
	const matches = useMemo(() => {
		if (needle.length === 0 || listing === null) return [];
		return listing.files.filter((entry) => !entry.isDir && entry.path.toLowerCase().includes(needle));
	}, [listing, needle]);

	const toggle = (path: string) => {
		setExpanded((previous) =>
			previous.includes(path) ? previous.filter((candidate) => candidate !== path) : [...previous, path],
		);
	};

	/** Appends the reference after a space, so it starts a fresh `@` token. */
	const reference = (path: string) => {
		const draft = state.draft;
		const needsSpace = draft.length > 0 && !/\s$/.test(draft);
		setDraft(`${draft}${needsSpace ? " " : ""}@${path} `);
		document.getElementById("litepi-composer")?.focus();
	};

	const renderNodes = (nodes: TreeNode[], depth: number): ReactNode =>
		nodes.map((node) => {
			if (node.dir) {
				const open = expanded.includes(node.path);
				return (
					<div key={node.path}>
						<button
							type="button"
							className={styles.treeRow}
							data-depth={Math.min(depth, 8)}
							data-kind="dir"
							onClick={() => toggle(node.path)}
							aria-expanded={open}
						>
							<SvgIcon name={open ? "chevron" : "chevronRight"} size={16} />
							<svg className={styles.folderIcon} viewBox="0 0 24 24" fill="none" aria-hidden="true">
								<path d="M3.5 8.5a2.5 2.5 0 0 1 2.5-2.5h3l1.7 2H18a2.5 2.5 0 0 1 2.5 2.5v6a2.5 2.5 0 0 1-2.5 2.5H6a2.5 2.5 0 0 1-2.5-2.5v-8Z" fill="currentColor" opacity=".25" />
								<path d="M3.5 11h17M3.5 8.5a2.5 2.5 0 0 1 2.5-2.5h3l1.7 2H18a2.5 2.5 0 0 1 2.5 2.5v6a2.5 2.5 0 0 1-2.5 2.5H6a2.5 2.5 0 0 1-2.5-2.5v-8Z" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
							</svg>
							<span className={styles.treeName}>{node.name}</span>
						</button>
						{open ? renderNodes(node.children, depth + 1) : null}
					</div>
				);
			}
			return (
				<button
					key={node.path}
					type="button"
					className={styles.treeRow}
					data-depth={Math.min(depth, 8)}
					data-kind="file"
					onClick={() => reference(node.path)}
					{...referenceTip}
				>
					<span className={styles.treeBullet} aria-hidden="true" />
					<span className={styles.treeName}>{node.name}</span>
				</button>
			);
		});

	return (
		<div className={styles.files}>
			<div className={styles.filesToolbar}>
				<input
					className={styles.filterInput}
					value={query}
					onChange={(event) => setQuery(event.target.value)}
					placeholder="筛选文件路径"
					aria-label="筛选文件路径"
					spellCheck={false}
				/>
				{cwd !== null ? (
					<div className={styles.filesActions}>
						<CopyButton text={cwd} label="复制根路径" iconOnly />
						<button
							type="button"
							className={styles.pathAction}
							{...openFolderTip}
							aria-label="在系统文件管理器中打开项目目录"
							onClick={() => {
								setOpenError(null);
								void openFolder().catch((failure: unknown) => setOpenError(failure instanceof Error ? failure.message : "无法打开系统文件管理器"));
							}}
						>
							<SvgIcon name="folderOpen" size={16} />
						</button>
					</div>
				) : null}
			</div>

			{cwd === null ? <p className={styles.hint}>还没有打开的项目：先在侧栏选一个。</p> : null}
			{openError !== null ? <p className={styles.hint} role="status">{openError}</p> : null}
			{error !== null ? <p className={styles.hint}>{error}</p> : null}
			{cwd !== null && listing === null && error === null ? <p className={styles.hint}>正在读取目录…</p> : null}

			{needle.length > 0 ? (
				matches.length === 0 ? (
					<p className={styles.hint}>没有匹配的文件</p>
				) : (
					<div className={styles.tree}>
						{matches.slice(0, MAX_MATCHES).map((entry) => (
							<button
								key={entry.path}
								type="button"
								className={styles.treeRow}
								data-depth={0}
								data-kind="file"
								onClick={() => reference(entry.path)}
								{...referenceTip}
							>
								<span className={styles.treeBullet} aria-hidden="true" />
								<span className={styles.treePath}>{entry.path}</span>
							</button>
						))}
						{matches.length > MAX_MATCHES ? (
							<p className={styles.hint}>还有 {matches.length - MAX_MATCHES} 项未列出，再输入几个字缩小范围</p>
						) : null}
					</div>
				)
			) : (
				<div className={styles.tree}>{renderNodes(tree, 0)}</div>
			)}

			{listing === null ? null : (
				<div className={`${styles.filesFooter} tabular`}>
					{listing.files.length} 项{listing.truncated ? " · 已截断" : ""}
				</div>
			)}
		</div>
	);
}
