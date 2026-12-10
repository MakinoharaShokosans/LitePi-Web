/**
 * Copies a path or an id and says 已复制 for a moment instead of opening a toast.
 *
 * The drawer's panels, the settings panes and the project list all offer something worth
 * copying — a session id, a log path, the workspace root, a provider key's header — so the
 * feedback lives in one place rather than in each row. It lives here, in the design system,
 * because three features need it and a feature may not import another feature.
 *
 * `iconOnly` is the same button as a glyph: a row that is mostly a value (an id, a path) gets
 * its copy action as a target beside the text instead of a word that repeats what the row
 * already says. The label stays on as the accessible name and the tooltip.
 */

import { useState } from "react";
import styles from "./CopyButton.module.css";
import { SvgIcon, useLeadTip } from "../index.ts";

export function CopyButton({ text, label, iconOnly = false }: { text: string; label: string; iconOnly?: boolean }) {
	const [copied, setCopied] = useState(false);
	const tip = useLeadTip(label);
	const cls = iconOnly ? `${styles.copyButton} ${styles.iconOnly}` : styles.copyButton;

	if (iconOnly) {
		return (
			<button
				type="button"
				className={cls}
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
				aria-label={label}
			>
				<SvgIcon name={copied ? "check" : "copy"} size={13} />
			</button>
		);
	}

	return (
		<button
			type="button"
			className={cls}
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
