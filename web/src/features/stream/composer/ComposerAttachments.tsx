/**
 * What the prompt carries besides its text, and the frame around the field that takes it.
 *
 * Two kinds of chip: images the operator picked, pasted or dropped, and workspace files whose
 * paths the bridge reads at send time. The frame is here because dropping anywhere on the box
 * is an attach — the textarea, the toolbar and the chips are all inside it.
 */

import { type DragEvent, type MouseEvent, type ReactNode, useRef, useState } from "react";
import type { ImageAttachment } from "../../../api/types.ts";
import { SvgIcon } from "../../../primitives/index.ts";
import { ImagePreview } from "../ImagePreview.tsx";
import styles from "./ComposerAttachments.module.css";

export interface ComposerAttachmentsProps {
	/** Workspace-relative paths the bridge will read into the message. */
	files: string[];
	images: ImageAttachment[];
	onRemoveFile: (path: string) => void;
	onRemoveImage: (index: number) => void;
}

/** The chip strips above the field; each strip only exists while it has something in it. */
export function ComposerAttachments({ files, images, onRemoveFile, onRemoveImage }: ComposerAttachmentsProps) {
	const [preview, setPreview] = useState<ImageAttachment | null>(null);
	return (
		<>
			{files.length > 0 ? (
				<div className={styles.attachmentStrip}>
					{files.map((path) => (
						<div key={path} className={styles.fileChip}>
							<SvgIcon name="note" size={12} />
							<span className={styles.attachmentName}>{path}</span>
							<button
								type="button"
								className={styles.attachmentRemove}
								onClick={() => onRemoveFile(path)}
								aria-label={`移除 ${path}`}
							>
								<SvgIcon name="close" size={12} />
							</button>
						</div>
					))}
					<span className={styles.fileChipHint}>发送时由桥读取内容</span>
				</div>
			) : null}

			{images.length > 0 ? (
				<div className={styles.attachmentStrip}>
					{images.map((attachment, index) => (
						<div key={`${attachment.name}_${index}`} className={styles.attachmentChip}>
							<button
								type="button"
								className={styles.attachmentPreview}
								onClick={() => setPreview(attachment)}
								aria-label={`查看 ${attachment.name}`}
							>
								<img
									className={styles.attachmentThumb}
									src={`data:${attachment.mimeType};base64,${attachment.data}`}
									alt=""
								/>
							</button>
							<span className={styles.attachmentName}>{attachment.name}</span>
							<button
								type="button"
								className={styles.attachmentRemove}
								onClick={() => onRemoveImage(index)}
								aria-label={`移除 ${attachment.name}`}
							>
								<SvgIcon name="close" size={12} />
							</button>
						</div>
					))}
				</div>
			) : null}
			{preview !== null ? (
				<ImagePreview
					src={`data:${preview.mimeType};base64,${preview.data}`}
					name={preview.name}
					onClose={() => setPreview(null)}
				/>
			) : null}
		</>
	);
}

export interface ComposerDropZoneProps {
	onFiles: (files: File[]) => void;
	children: ReactNode;
}

/** The box the field sits in: a drop anywhere on it is an attach, and the border says so. */
export function ComposerDropZone({ onFiles, children }: ComposerDropZoneProps) {
	const [dragging, setDragging] = useState(false);
	const boxRef = useRef<HTMLDivElement | null>(null);

	/**
	 * Moves the card's morning light to the cursor.
	 *
	 * The highlight is a radial gradient positioned by two custom properties, so following the
	 * pointer is a pair of property writes, not a re-render — the card cannot afford to rebuild a
	 * textarea on every mouse move. These are not JSX styles for that reason: nothing in the
	 * markup knows where the light is.
	 */
	const trackLight = (event: MouseEvent<HTMLDivElement>) => {
		const box = boxRef.current;
		if (box === null) return;
		const rect = box.getBoundingClientRect();
		box.style.setProperty("--mx", `${event.clientX - rect.left}px`);
		box.style.setProperty("--my", `${event.clientY - rect.top}px`);
	};

	const onDrop = (event: DragEvent<HTMLDivElement>) => {
		event.preventDefault();
		setDragging(false);
		onFiles([...event.dataTransfer.files]);
	};

	return (
		<div
			ref={boxRef}
			className={styles.box}
			data-dragging={dragging ? "true" : "false"}
			onMouseMove={trackLight}
			onDragOver={(event) => {
				event.preventDefault();
				setDragging(true);
			}}
			onDragLeave={() => setDragging(false)}
			onDrop={onDrop}
		>
			{children}
		</div>
	);
}
