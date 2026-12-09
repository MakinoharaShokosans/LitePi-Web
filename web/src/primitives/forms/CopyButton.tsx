/**
 * Copies a path or an id and says 已复制 for a moment instead of opening a toast.
 *
 * The drawer's panels, the settings panes and the project list all offer something worth
 * copying — a session id, a log path, the workspace root, a provider key's header — so the
 * feedback lives in one place rather than in each row. It lives here, in the design system,
 * because three features need it and a feature may not import another feature.
 */

import { useState } from "react";
import styles from "./CopyButton.module.css";
import { useLeadTip } from "../index.ts";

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
