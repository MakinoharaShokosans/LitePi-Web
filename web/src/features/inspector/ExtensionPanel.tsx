/**
 * The panels extensions asked for, one block per key.
 *
 * `setWidget(key, lines)` is the only multi-line surface pi's RPC mode offers — `pi-subagents`
 * shows its running children through it, and in a terminal those lines are the progress panel.
 * They are drawn here as they arrive, in a mono block, because re-implementing an extension's
 * layout from its text lines would be a guess about which line means what.
 */

import { useConsole } from "../../state/console-store.tsx";
import styles from "./InspectorDrawer.module.css";

export function ExtensionPanel() {
	const { state } = useConsole();
	const widgets = Object.entries(state.extensionWidgets);
	const statuses = Object.entries(state.extensionStatus);

	if (widgets.length === 0 && statuses.length === 0) {
		return <p className={styles.hint}>这个会话的扩展还没有写任何东西。</p>;
	}

	return (
		<>
			{statuses.length > 0 ? (
				<section className={styles.section}>
					<h3 className={styles.sectionTitle}>状态</h3>
					{statuses.map(([key, text]) => (
						<div className={styles.metricRow} key={key}>
							<span className={styles.metricLabel}>{key}</span>
							<span className={styles.metricValue}>{text}</span>
						</div>
					))}
				</section>
			) : null}

			{widgets.map(([key, lines]) => (
				<section className={styles.section} key={key}>
					<h3 className={styles.sectionTitle}>{key}</h3>
					<div className={styles.widgetLines}>
						{lines.map((line, index) => (
							<span key={`${index}-${line}`}>{line === "" ? "\u00a0" : line}</span>
						))}
					</div>
				</section>
			))}
		</>
	);
}
