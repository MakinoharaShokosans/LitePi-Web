/**
 * 外观: this browser's own two looks, and nothing that needs pi to restart.
 *
 * The console paints paper or blueprint; both are the same instrument, so the choice is two
 * buttons rather than a theme editor. pi's own `theme` key is a TUI setting and stays out of
 * here on purpose — changing it would not change this window. No preview pane either: a
 * screenshot of the other theme is a second copy of the palette that drifts the first time a
 * token changes.
 */

import { useConsole } from "../../state/console-store.tsx";
import styles from "./SettingsDialog.module.css";

export function AppearanceSection() {
	const { state, toggleTheme } = useConsole();
	const dark = state.theme === "dark";

	return (
		<div className={styles.tabBody}>
			<section className={styles.group}>
				<h3 className={styles.groupTitle}>主题</h3>
				<div className={styles.row}>
					<div className={styles.rowText}>
						<span className={styles.rowLabel}>界面配色</span>
						<span className={styles.rowHint}>
							纸面（浅色）或蓝图（深色）。只影响这个浏览器窗口，存在本地，不改 pi 的配置。
						</span>
					</div>
					<div className={styles.segmented} role="radiogroup" aria-label="界面配色">
						<button
							type="button"
							role="radio"
							aria-checked={!dark}
							data-active={!dark}
							onClick={() => {
								if (dark) toggleTheme();
							}}
						>
							浅色
						</button>
						<button
							type="button"
							role="radio"
							aria-checked={dark}
							data-active={dark}
							onClick={() => {
								if (!dark) toggleTheme();
							}}
						>
							深色
						</button>
					</div>
				</div>

				<div className={styles.row}>
					<div className={styles.rowText}>
						<span className={styles.rowLabel}>跟随系统</span>
						<span className={styles.rowHint}>
							不跟随：深浅只由上面这个按钮决定，系统换了配色这里不换。
						</span>
					</div>
					<span className={styles.badge} data-state="declined">
						手动
					</span>
				</div>
			</section>

			<section className={styles.group}>
				<h3 className={styles.groupTitle}>其余视觉</h3>
				<div className={styles.row}>
					<div className={styles.rowText}>
						<span className={styles.rowHint}>
							字号、行距、动效都写在 <code>web/src/tokens/tokens.css</code> 里，改那里，不在这里。
							系统开了「减少动态效果」时，抽屉与对话框的动画会自己关掉。
						</span>
					</div>
				</div>
			</section>
		</div>
	);
}
