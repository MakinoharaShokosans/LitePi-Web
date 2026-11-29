/**
 * The bridge's startup check, as one strip above the transcript.
 *
 * It says what is wrong with this machine and what the bridge changed on disk while
 * starting. Collapsed it is a single quiet line with a count; expanded it lists the
 * checks and the changes. It is never a dialog: an `error` in it must not stand between
 * the operator and the conversation.
 */

import type { PreflightLevel } from "../../api/types.ts";
import { useConsole } from "../../state/console-store.tsx";
import styles from "./PreflightBar.module.css";

/** The word on each row, in the console's small-caps register. */
const LEVEL_LABEL: Record<PreflightLevel, string> = {
	ok: "OK",
	info: "INFO",
	warn: "WARN",
	error: "ERROR",
};

/**
 * What the collapsed line counts, read off exactly the rows the strip would show when open.
 *
 * Every category that is present gets a number: a warn-only run reads `2 项警告`, a clean
 * run that only moved projects aside reads `1 处改动`.
 */
function preflightCount(
	checks: { level: PreflightLevel }[],
	changeCount: number,
): { text: string; level: "error" | "warn" | "change" } | null {
	const errors = checks.filter((check) => check.level === "error").length;
	const warns = checks.filter((check) => check.level === "warn").length;
	const parts: string[] = [];
	if (errors > 0) parts.push(`${errors} 项错误`);
	if (warns > 0) parts.push(`${warns} 项警告`);
	if (changeCount > 0) parts.push(`${changeCount} 处改动`);
	if (parts.length === 0) return null;
	const level = errors > 0 ? "error" : warns > 0 ? "warn" : "change";
	return { text: parts.join(" · "), level };
}

export function PreflightBar() {
	const { state, checkPreflight, togglePreflight, dismissPreflight } = useConsole();
	const report = state.preflight;

	// A clean run is one with nothing to read: every check `ok`, nothing moved, nothing left
	// mounted. `ok` alone only means "no error", so warn-only runs have to stay up.
	if (report === null || state.preflightDismissed) return null;
	const noisy = report.checks.some((check) => check.level === "warn" || check.level === "error");
	if (report.ok && report.changes.length === 0 && report.unmounted.length === 0 && !noisy) return null;

	const count = preflightCount(report.checks, report.changes.length);

	return (
		<section className={styles.strip} aria-label="启动检查">
			<div className={styles.bar}>
				<span className={styles.title}>PREFLIGHT</span>
				{count === null ? null : (
					<span className={styles.count} data-level={count.level}>
						{count.text}
					</span>
				)}
				<span className={styles.meta}>
					{report.checks.length} 项检查 · {report.durationMs} ms
				</span>
				<div className={styles.actions}>
					<button type="button" className={styles.action} onClick={togglePreflight}>
						{state.preflightOpen ? "收起" : "展开"}
					</button>
					<button type="button" className={styles.action} onClick={() => void checkPreflight(true)}>
						重新检查
					</button>
					<button type="button" className={styles.action} onClick={dismissPreflight}>
						忽略
					</button>
				</div>
			</div>

			{state.preflightOpen ? (
				<div className={styles.body}>
					{report.checks.map((check) => (
						<div key={check.id} className={styles.row} data-level={check.level}>
							<span className={styles.dot} aria-hidden="true" />
							<span className={styles.level}>{LEVEL_LABEL[check.level]}</span>
							<span className={styles.checkTitle}>{check.title}</span>
							{check.detail === undefined ? null : (
								<span className={styles.checkDetail}>{check.detail}</span>
							)}
						</div>
					))}

					{report.changes.length > 0 ? (
						<div className={styles.block}>
							<span className={styles.blockLabel}>已改动</span>
							{report.changes.map((change, index) => (
								<div key={`${change.kind}_${index}`} className={styles.changeRow}>
									<span className={styles.changeDetail}>{change.detail}</span>
									{change.trashPath === undefined ? null : (
										<code className={styles.path}>{change.trashPath}</code>
									)}
								</div>
							))}
						</div>
					) : null}

					{report.unmounted.length > 0 ? (
						<div className={styles.block}>
							<span className={styles.blockLabel}>未处理</span>
							{report.unmounted.map((path) => (
								<div key={path} className={styles.changeRow}>
									<code className={styles.path}>{path}</code>
								</div>
							))}
						</div>
					) : null}
				</div>
			) : null}
		</section>
	);
}
