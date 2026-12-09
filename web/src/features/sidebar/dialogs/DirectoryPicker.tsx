/**
 * 添加项目的目录浏览器: the operator walks the bridge host's tree instead of typing a path.
 *
 * Every listing comes from the bridge, in the bridge's own separators and absolute paths, so
 * this panel never joins a path itself: `parent`, `roots` and each entry's `path` are used
 * exactly as the host reported them, and an empty request path means "the host's home".
 */

import { type KeyboardEvent, type ReactElement, useEffect, useState } from "react";
import type { FsEntry, FsListing } from "../../../api/types.ts";
import { SvgIcon } from "../../../primitives/index.ts";
import { useConsole } from "../../../state/console-store.tsx";
import styles from "./DirectoryPicker.module.css";

export interface DirectoryPickerProps {
	/** Where to open; `""` or nothing is the bridge host's home directory. */
	initialPath?: string;
	/** Picked path: always the directory that is open, never a row. */
	onPick: (path: string) => void;
	onCancel?: () => void;
}

/**
 * Case-insensitive substring on the name, in the listing's own order.
 *
 * A blank query is the listing itself — the same array, so the caller can compare refs and
 * does not pay for a copy on every keystroke of an empty box.
 */
export function filterFsEntries(entries: FsEntry[], query: string): FsEntry[] {
	const needle = query.trim().toLowerCase();
	if (needle.length === 0) return entries;
	return entries.filter((entry) => entry.name.toLowerCase().includes(needle));
}

/** How many rows of this listing are hidden, for the toggle that reveals them. */
export function hiddenCount(entries: FsEntry[]): number {
	return entries.filter((entry) => entry.hidden).length;
}

export function DirectoryPicker({ initialPath, onPick, onCancel }: DirectoryPickerProps): ReactElement {
	const { browse } = useConsole();
	/** The path to list. Navigation only ever changes this, never the painted listing. */
	const [requested, setRequested] = useState(initialPath ?? "");
	const [listing, setListing] = useState<FsListing | null>(null);
	const [error, setError] = useState<string | null>(null);
	/** Bumped by 重试: the same path, asked again. */
	const [attempt, setAttempt] = useState(0);
	const [query, setQuery] = useState("");
	/** Hidden rows are the directory as an editor shows it; this is the one control that says otherwise. */
	const [showHidden, setShowHidden] = useState(false);

	useEffect(() => {
		let cancelled = false;
		// The previous listing is dropped before the next one lands: a row of the directory
		// we just left must not stay clickable while its replacement is in flight.
		setListing(null);
		setError(null);
		void browse(requested)
			.then((next) => {
				if (!cancelled) setListing(next);
			})
			.catch((failure: unknown) => {
				if (!cancelled) setError(failure instanceof Error ? failure.message : "读取目录失败");
			});
		return () => {
			cancelled = true;
		};
	}, [browse, requested, attempt]);

	const navigate = (path: string) => {
		// The filter described the directory that was open; the next one starts unfiltered so
		// its count and its rows always talk about the same listing.
		setQuery("");
		setRequested(path);
	};

	if (error !== null) {
		return (
			<div className={styles.picker}>
				<p className={styles.errorText}>{error}</p>
				<button type="button" className={styles.plainButton} onClick={() => setAttempt((count) => count + 1)}>
					重试
				</button>
			</div>
		);
	}

	// Reading the directory, whether it is the first paint or a step into a child.
	if (listing === null) return <p className={styles.quiet}>正在读取目录…</p>;

	const filtering = query.trim().length > 0;
	const hidden = hiddenCount(listing.entries);
	const rows = filterFsEntries(listing.entries, query).filter(
		(entry) => filtering || showHidden || !entry.hidden,
	);

	const onFilterKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
		if (event.key !== "Enter") return;
		event.preventDefault();
		// With a filter, the first match is what Enter means; without one it is this directory.
		if (!filtering) {
			onPick(listing.path);
			return;
		}
		const [first] = rows;
		if (first !== undefined) onPick(first.path);
	};

	return (
		<div className={styles.picker}>
			<div className={styles.pathRow}>
				<button
					type="button"
					className={styles.stepButton}
					disabled={listing.parent === null}
					onClick={() => {
						if (listing.parent !== null) navigate(listing.parent);
					}}
				>
					上级
				</button>
				<span className={styles.pathText}>{listing.path}</span>
			</div>

			{listing.roots.length > 0 ? (
				<div className={styles.roots}>
					{listing.roots.map((root) => (
						<button
							key={`${root.label}:${root.path}`}
							type="button"
							className={styles.rootChip}
							data-active={root.path === listing.path ? "true" : "false"}
							title={root.path}
							onClick={() => navigate(root.path)}
						>
							{root.label}
						</button>
					))}
				</div>
			) : null}

			{/* Directories that exist but could not be read: they explain why a row is missing. */}
			{listing.problems.map((problem) => (
				<p key={problem} className={styles.problemLine}>
					{problem}
				</p>
			))}

			<div className={styles.filterRow}>
				<input
					className={styles.filterInput}
					placeholder="按名称筛选…"
					aria-label="筛选目录名称"
					value={query}
					onChange={(event) => setQuery(event.target.value)}
					onKeyDown={onFilterKeyDown}
				/>
				<span className={styles.count}>{rows.length} 个目录</span>
				<label className={styles.hiddenToggle}>
					<input
						type="checkbox"
						checked={showHidden}
						onChange={(event) => setShowHidden(event.target.checked)}
					/>
					<span>{hidden === 0 ? "显示隐藏" : `显示隐藏 ${hidden}`}</span>
				</label>
			</div>

			{rows.length === 0 ? (
				<p className={styles.quiet}>
					{filtering ? "没有匹配的目录。" : "这个目录下没有子目录。"}
				</p>
			) : (
				<ul className={styles.list} aria-label="目录列表">
					{rows.map((entry) => (
						<li key={entry.path}>
							<button
								type="button"
								className={styles.row}
								data-hidden={entry.hidden ? "true" : "false"}
								onClick={() => navigate(entry.path)}
							>
								<SvgIcon name="folder" size={14} className={styles.rowIcon} />
								<span className={styles.rowName}>{entry.name}</span>
								{entry.hidden ? <span className={styles.hiddenTag}>隐藏</span> : null}
							</button>
						</li>
					))}
				</ul>
			)}

			{listing.truncated ? (
				<p className={styles.note}>列表在 2000 项处被截断：用筛选找目标，或直接输入完整路径。</p>
			) : null}

			<div className={styles.footer}>
				{onCancel === undefined ? null : (
					<button type="button" className={styles.plainButton} onClick={onCancel}>
						取消
					</button>
				)}
				<button type="button" className={styles.pickButton} onClick={() => onPick(listing.path)}>
					选择这个目录
				</button>
			</div>
		</div>
	);
}
