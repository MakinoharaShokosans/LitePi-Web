/**
 * The reasoning a turn did before it answered, as one collapsible block.
 *
 * Thinking is expensive to read and often the most useful thing in the transcript, so how
 * loudly it shows is a console-wide setting: collapsed, expanded, or hidden.
 */

import { useEffect, useRef, useState } from "react";
import { SvgIcon } from "../../primitives/index.ts";
import { useConsole } from "../../state/console-store.tsx";
import styles from "./InferenceStream.module.css";

export function ThinkingBlock({ text, streaming }: { text: string; streaming?: boolean }) {
	const { state } = useConsole();
	const [manualExpanded, setManualExpanded] = useState<boolean | null>(null);
	const defaultExpanded = state.thinkingDisplay === "expanded" || Boolean(streaming);
	const expanded = manualExpanded ?? defaultExpanded;
	const tailRef = useRef<HTMLDivElement | null>(null);

	useEffect(() => {
		if (streaming && tailRef.current) {
			tailRef.current.scrollTop = tailRef.current.scrollHeight;
		}
	}, [streaming, text]);

	if (!text.trim()) return null;
	if (state.thinkingDisplay === "hidden" && !streaming) return null;

	return (
		<div className={styles.thinkingBlock}>
			<button
				type="button"
				className={styles.thinkingToggle}
				onClick={() => setManualExpanded(!(manualExpanded ?? Boolean(streaming)))}
				aria-expanded={expanded}
			>
				<span className={styles.thinkingTitle}>
					<span className={streaming ? styles.thinkingPulse : styles.thinkingGlyph}>{streaming ? "◐" : "▸"}</span>
					<span>{streaming ? "正在思考..." : "思考过程"}</span>
					<span className={styles.thinkingMeta}>· {text.length} 字</span>
				</span>
				<SvgIcon name="chevron" size={11} rotated={expanded} />
			</button>
			{expanded ? (
				<div ref={tailRef} className={styles.thinkingBody}>
					{text}
				</div>
			) : null}
		</div>
	);
}
