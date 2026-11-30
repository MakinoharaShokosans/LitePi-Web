/**
 * The strip the static demo site wears: what this page is, and where the real thing is.
 *
 * The demo is a build, not a mode: it ships one transport that answers from a fixtures file,
 * so the console looks alive while touching nothing — no pi, no workspace, no key. A page
 * that can be mistaken for a working console has to say otherwise before anything else is
 * read, which is why this sits above the shell rather than inside a menu.
 */

import styles from "./DemoRibbon.module.css";

const REPO = "https://github.com/MakinoharaShokosans/LitePi-Web";

export function DemoRibbon() {
	return (
		<div className={styles.ribbon} role="note">
			<span className={styles.tag}>DEMO</span>
			<span className={styles.text}>
				这是静态演示：会话、工具输出与设置都是内置示例，不会连接任何 pi，也不会写你的磁盘。
			</span>
			<a className={styles.link} href={REPO} target="_blank" rel="noreferrer noopener">
				源码与自托管方式 ↗
			</a>
		</div>
	);
}
