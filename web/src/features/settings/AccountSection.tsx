/**
 * 账户: the one door out, and what is behind it.
 *
 * The bridge can run with a password or without one. Both states are shown plainly here —
 * a console that hides "no password" is worse than one that says it — and 退出登录 only
 * exists when there is a session to end.
 */

import { useEffect, useState } from "react";

import { useConsole } from "../../state/console-store.tsx";
import { Badge, Group, PaneNote, Row } from "./controls.tsx";
import styles from "./SettingsControls.module.css";
import shellStyles from "./SettingsDialog.module.css";

export function AccountSection() {
	const { state, logout } = useConsole();
	const required = state.auth.required;
	const authenticated = state.auth.authenticated;
	// The address is the one fact a reader of this pane actually needs to act on: it is what
	// they typed, and it is what they would have to send to someone else.
	const [origin, setOrigin] = useState("");
	useEffect(() => setOrigin(window.location.origin), []);

	return (
		<div className={`${shellStyles.tabBody} ${shellStyles.paneFill}`}>
			<Group title="访问口令">
				<Row
					label={required ? (authenticated ? "这个浏览器已登录" : "这个浏览器未登录") : "任何人都能打开这个地址"}
					hint={
						required
							? "口令由 LITEPI_PASSWORD 提供，写在 Cookie 里，只在这个浏览器有效。"
							: "没有设 LITEPI_PASSWORD：bridge 只应绑定在本机或可信网络里。"
					}
				>
					<div className={styles.rowControl}>
						<Badge state={required ? "trusted" : "caution"}>{required ? "已启用" : "未启用"}</Badge>
						{required && authenticated ? (
							<button type="button" className={styles.plainButton} onClick={() => void logout()}>
								退出登录
							</button>
						) : null}
					</div>
				</Row>
			</Group>

			<Group title="这个地址">
				<Row label="访问入口" hint="bridge 监听的地址加端口；换机器或端口就换这一个。">
					<span className={styles.rowMono}>{origin}</span>
				</Row>
			</Group>

			<PaneNote>
				换口令要改 bridge 的环境变量再重启它；这里不写口令，也不读 pi 的 auth.json ——
				那份登录态属于模型供应商，在「API 端点」里管。
			</PaneNote>
		</div>
	);
}
