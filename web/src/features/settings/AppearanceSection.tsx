/**
 * 外观: this browser's own two looks, and nothing that needs pi to restart.
 *
 * The console paints paper or blueprint; both are the same instrument, so the choice is two
 * buttons rather than a theme editor. pi's own `theme` key is a TUI setting and stays out of
 * here on purpose — changing it would not change this window. No preview pane either: a
 * screenshot of the other theme is a second copy of the palette that drifts the first time a
 * token changes.
 */

import { useEffect, useState } from "react";

import { useConsole } from "../../state/console-store.tsx";
import { Badge, Group, Row, PaneNote } from "./controls.tsx";
import styles from "./AppearanceSection.module.css";
import shellStyles from "./SettingsDialog.module.css";

const THEMES = [
	{ value: "light", label: "纸面浅色", code: "PAPER" },
	{ value: "dark", label: "蓝图深色", code: "INK" },
] as const;

/**
 * What the system asks for, read the same way the stylesheet does. 外观 used to describe
 * this in prose ("系统开了「减少动态效果」时，动画会自己关掉") — a sentence about a fact the
 * page can just look up, written in the vocabulary of the person who implemented it.
 */
function useSystemPreference(query: string): boolean {
	const [reduced, setReduced] = useState(false);
	useEffect(() => {
		const list = window.matchMedia(query);
		setReduced(list.matches);
		const onChange = (event: MediaQueryListEvent) => setReduced(event.matches);
		list.addEventListener("change", onChange);
		return () => list.removeEventListener("change", onChange);
	}, []);
	return reduced;
}

export function AppearanceSection() {
	const { state, toggleTheme } = useConsole();
	const dark = state.theme === "dark";
	const reducedMotion = useSystemPreference("(prefers-reduced-motion: reduce)");
	const systemDark = useSystemPreference("(prefers-color-scheme: dark)");

	return (
		<div className={`${shellStyles.tabBody} ${shellStyles.paneFill}`}>
			<Group title="主题">
				<div className={styles.themeGrid} role="group" aria-label="界面配色">
					{THEMES.map((item) => {
						const active = state.theme === item.value;
						return (
							<button
								key={item.value}
								type="button"
								className={styles.themeCard}
								data-active={active}
								aria-pressed={active}
								onClick={() => {
									if ((item.value === "dark") !== dark) toggleTheme();
								}}
							>
								<div className={styles.themePreview} data-tone={item.value} aria-hidden="true">
									<div className={styles.themePreviewBar}>
										<span className={styles.themePreviewDot} />
										<span className={styles.themePreviewDot} />
										<span className={`${styles.themePreviewLine} ${styles.themePreviewBarLine}`} />
									</div>
									<div className={styles.themePreviewBody}>
										<span className={`${styles.themePreviewLine} ${styles.themePreviewBodyLineWide}`} />
										<span className={`${styles.themePreviewLine} ${styles.themePreviewBodyLineNarrow}`} />
									</div>
								</div>
								<div className={styles.themeCardMeta}>
									<span className={styles.themeCardTitle}>{item.label}</span>
									<span className={styles.themeCardSub}>{active ? "当前" : item.code}</span>
								</div>
							</button>
						);
					})}
				</div>

				<Row label="跟随系统" hint="深浅只由上面这个选择决定；系统换了配色，这里不换。">
					<Badge state="declined">手动</Badge>
				</Row>
			</Group>

			{/* Two reads, not two settings: these are the system's answers, and showing them is
			    the difference between "why did it stop animating" and a bug report. */}
			<Group title="系统偏好">
				<Row label="减少动态效果" hint="系统设置，控制台只读取：开启时抽屉、对话与提示不再播放动画。">
					<Badge state={reducedMotion ? "trusted" : "declined"}>
						{reducedMotion ? "已开启" : "未开启"}
					</Badge>
				</Row>
				<Row label="系统配色" hint="系统设置，控制台只读取：配色只由上面那个选择决定。">
					<Badge state="declined">{systemDark ? "深色" : "浅色"}</Badge>
				</Row>
			</Group>

			<PaneNote>
				这一页只写这个浏览器的本地偏好，不碰 pi 的配置；字号与动效由控制台自己决定，没有可调的旋钮。
			</PaneNote>
		</div>
	);
}
