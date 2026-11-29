/**
 * Copies a path or an id and says 已复制 for a moment instead of opening a toast.
 *
 * Both drawer panels offer something worth copying — a session id, a log path, the
 * workspace root — so the feedback lives in one place rather than in each row.
 */

import { useState } from "react";
import { useLeadTip } from "../../primitives/index.ts";
import styles from "./InspectorDrawer.module.css";

export function CopyButton({ text, label }: { text: string; label: string }) {
	const [copied, setCopied] = useState(false);
	const tip = useLeadTip(label);
	return (
		<button
			type="button"
			className={styles.copyButton}
			onClick={() => {
				void navigator.clipboard
					?.writeText(text)
					.then(() => {
						setCopied(true);
						window.setTimeout(() => setCopied(false), 1200);
					})
					.catch(() => undefined);
			}}
			{...tip}
		>
			{copied ? "已复制" : label}
		</button>
	);
}
