/**
 * A failed request as a card: what went wrong, the links the message contained, the raw
 * text behind a fold, and the actions that can actually help.
 *
 * Provider errors arrive as one long string with URLs in it. Printed as prose, a URL wraps
 * mid-word and cannot be clicked, and there is no way back to a retry.
 */

import { useState } from "react";
import type { ConsoleError } from "../../../api/types.ts";
import { SvgIcon } from "../../../primitives/index.ts";
import styles from "./ErrorCard.module.css";

export interface ErrorCardProps {
	error: ConsoleError;
	/** Sends the turn's prompt again; absent when there is nothing to resend. */
	onRetry?: () => void;
	/** Opens the model picker in the composer. */
	onSwitchModel?: () => void;
}

export function ErrorCard({ error, onRetry, onSwitchModel }: ErrorCardProps) {
	const [showRaw, setShowRaw] = useState(false);

	return (
		<div className={styles.card} role="alert">
			<div className={styles.head}>
				<span className={styles.badge} aria-hidden="true">
					!
				</span>
				<span className={styles.title}>{error.title}</span>
			</div>

			{error.detail !== undefined ? <p className={styles.detail}>{error.detail}</p> : null}

			{error.links.length > 0 ? (
				<ul className={styles.links}>
					{error.links.map((link) => (
						<li key={link}>
							<a className={styles.link} href={link} target="_blank" rel="noreferrer noopener">
								{link}
							</a>
						</li>
					))}
				</ul>
			) : null}

			<div className={styles.actions}>
				{onRetry !== undefined ? (
					<button
						type="button"
						className={styles.action}
						data-primary={error.retryable ? "true" : "false"}
						onClick={onRetry}
					>
						重试
					</button>
				) : null}
				{onSwitchModel !== undefined ? (
					<button type="button" className={styles.action} onClick={onSwitchModel}>
						换个模型重试
					</button>
				) : null}
				<button type="button" className={styles.action} onClick={() => setShowRaw((value) => !value)}>
					{showRaw ? "收起原始错误" : "查看原始错误"}
					<SvgIcon name="chevron" size={12} rotated={showRaw} />
				</button>
			</div>

			{/* The provider's raw text is long enough to scroll, and the scrollbar is hidden
			    app-wide, so the block takes focus to be reachable from the keyboard. */}
			{showRaw ? (
				<pre
					className={styles.raw}
					tabIndex={0}
					role="region"
					aria-label={`原始错误 · ${error.title}`}
				>
					{error.raw}
				</pre>
			) : null}
		</div>
	);
}
