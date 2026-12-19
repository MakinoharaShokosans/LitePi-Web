/**
 * 项目 header of the rail: the filter box and the two buttons that open a search or register
 * another directory. The filter itself lives in the sidebar; this only reports keystrokes.
 */

import type { RefObject } from "react";
import { SvgIcon, useLeadTip } from "../../../primitives/index.ts";
import styles from "../WorkspaceSidebar.module.css";

export interface SidebarSearchProps {
	/** The console's search input: Ctrl+K focuses this field through the shell. */
	searchInputRef: RefObject<HTMLInputElement | null>;
	searchOpen: boolean;
	/** The field's text as typed: the shell decides how it filters. */
	value: string;
	onToggle: () => void;
	onQuery: (value: string) => void;
	onAdd: () => void;
}

export function SidebarSearch({ searchInputRef, searchOpen, value, onToggle, onQuery, onAdd }: SidebarSearchProps) {
	const searchTip = useLeadTip("筛选项目与会话", "Ctrl+K");
	const addWorkspaceTip = useLeadTip("添加项目：只登记目录，不启动 pi");

	return (
		<>
			<div className={styles.sectionHeader}>
				<span className={styles.sectionTitle}>项目</span>
				<div className={styles.sectionBtns}>
					<button
						type="button"
						className={styles.iconBtn}
						data-active={searchOpen ? "true" : "false"}
						onClick={onToggle}
						{...searchTip}
					>
						<SvgIcon name="search" size={18} />
					</button>
					<button type="button" className={styles.iconBtn} onClick={onAdd} {...addWorkspaceTip}>
						<SvgIcon name="plus" size={18} />
					</button>
				</div>
			</div>

			{searchOpen ? (
				<div className={styles.searchBar}>
					<input
						ref={searchInputRef}
						className={styles.searchInput}
						placeholder="搜索项目或会话..."
						value={value}
						onChange={(event) => onQuery(event.target.value)}
					/>
					{value ? (
						<button
							type="button"
							className={styles.iconBtn}
							onClick={() => onQuery("")}
							aria-label="清空搜索"
						>
							<SvgIcon name="close" size={12} />
						</button>
					) : null}
				</div>
			) : null}
		</>
	);
}
