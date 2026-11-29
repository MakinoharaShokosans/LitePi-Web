/**
 * 账户: the one door out, and what is behind it.
 *
 * The bridge can run with a password or without one. Both states are shown plainly here —
 * a console that hides "no password" is worse than one that says it — and 退出登录 only
 * exists when there is a session to end.
 */

import { useConsole } from "../../state/console-store.tsx";
import styles from "./SettingsDialog.module.css";

export function AccountSection() {
	const { state, logout } = useConsole();
	const required = state.auth.required;
	const authenticated = state.auth.authenticated;

	return (
		<div className={styles.tabBody}>
			<section className={styles.group}>
				<h3 className={styles.groupTitle}>访问口令</h3>
				<div className={styles.row}>
					<div className={styles.rowText}>
						<span className={styles.rowLabel}>
							<span className={styles.badge} data-state={required ? "trusted" : "declined"}>
								{required ? "已启用" : "未启用"}
							</span>
							{required ? (authenticated ? "这个浏览器已登录" : "这个浏览器未登录") : "任何人都能打开这个地址"}
						</span>
						<span className={styles.rowHint}>
							{required
								? "口令由 LITEPI_PASSWORD 提供，写在 Cookie 里，只在这个浏览器有效。"
								: "没有设 LITEPI_PASSWORD：bridge 只应绑定在本机或可信网络里。"}
						</span>
					</div>
					{required && authenticated ? (
						<button type="button" className={styles.plainButton} onClick={() => void logout()}>
							退出登录
						</button>
					) : null}
				</div>
			</section>

			<section className={styles.group}>
				<h3 className={styles.groupTitle}>这一页能做什么</h3>
				<div className={styles.row}>
					<div className={styles.rowText}>
						<span className={styles.rowHint}>
							换口令要改 bridge 的环境变量再重启它；这里不写口令，也不读 pi 的{" "}
							<code>auth.json</code> —— 那份登录态属于模型供应商，在「API 端点」里管。
						</span>
					</div>
				</div>
			</section>
		</div>
	);
}
