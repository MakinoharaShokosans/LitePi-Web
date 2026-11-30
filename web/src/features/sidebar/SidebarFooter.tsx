/**
 * The rail's one door into 设置: theme, account, providers, skills and MCP all live behind it,
 * so the footer keeps a single line instead of a control strip.
 */

import { SvgIcon, useLeadTip } from "../../primitives/index.ts";
import styles from "./SidebarFooter.module.css";
import shellStyles from "./WorkspaceSidebar.module.css";

export interface SidebarFooterProps {
	/** Written to disk but not loaded by the running pi: the entry says so in amber. */
	configStale: boolean;
	onOpenSettings: () => void;
}

export function SidebarFooter({ configStale, onOpenSettings }: SidebarFooterProps) {
	const settingsTip = useLeadTip("设置：技能、MCP、API 端点、外观与账户", "Ctrl+,");

	return (
		<div className={shellStyles.footer}>
			<button type="button" className={styles.footerEntry} onClick={onOpenSettings} {...settingsTip}>
				<SvgIcon name="settings" size={12} />
				<span className={styles.footerLabel}>设置</span>
				{configStale ? <span className={styles.footerStale} title="配置待生效" /> : null}
				<span className={styles.footerCode}>Ctrl+,</span>
			</button>
		</div>
	);
}
