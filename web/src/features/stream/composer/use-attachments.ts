/**
 * What the prompt carries besides its text: the images the operator picked or dropped, the
 * workspace files the bridge reads at send time, and the one line that says a cap turned
 * something away.
 *
 * The set arithmetic lives in `attachments.ts`; this holds the three lists as state and the
 * handful of moves a keystroke makes, so the composer can render them and nothing more. The
 * send flow gets `images` / `files` to read and `clear` / `restore` to put back — it never
 * reaches into the state itself.
 */

import { useCallback, useState } from "react";
import { MAX_IMAGES, MAX_INLINED_FILES } from "../../../api/constants.ts";
import type { ImageAttachment } from "../../../api/types.ts";
import {
	imageFiles,
	mergeAttachments,
	toAttachment,
	withInlinedFile,
	withoutAttachmentAt,
	withoutInlinedFile,
} from "./attachments.ts";

export interface AttachmentDraft {
	images: ImageAttachment[];
	/** Workspace-relative files the bridge reads and appends, same as `pi @file`. */
	files: string[];
	/** A cap that dropped something, or a refusal from the bridge; `null` hides the bar. */
	notice: string | null;
	hasPayload: boolean;
	/** Reads and downscales the images among `offered`; anything else is ignored. */
	addImages: (offered: File[]) => Promise<void>;
	/** Adds one workspace file, saying so when the list is already full. */
	addFile: (path: string) => void;
	removeImage: (index: number) => void;
	removeFile: (path: string) => void;
	say: (message: string | null) => void;
	/** Empties both rows once the prompt is on its way. */
	clear: () => void;
	/** Puts back what a refused send was carrying. */
	restore: (images: ImageAttachment[], files: string[]) => void;
}

export function useAttachments(): AttachmentDraft {
	const [images, setImages] = useState<ImageAttachment[]>([]);
	const [files, setFiles] = useState<string[]>([]);
	const [notice, setNotice] = useState<string | null>(null);

	const addImages = useCallback(async (offered: File[]) => {
		const picked = imageFiles(offered);
		if (picked.length === 0) return;
		const read = await Promise.all(picked.map((file) => toAttachment(file)));
		setImages((previous) => {
			const { kept, dropped } = mergeAttachments(previous, read);
			if (dropped > 0) setNotice(`最多 ${MAX_IMAGES} 张图片，已忽略 ${dropped} 张`);
			return kept;
		});
	}, []);

	const addFile = useCallback((path: string) => {
		setFiles((previous) => {
			const { kept, full } = withInlinedFile(previous, path);
			if (full) setNotice(`最多内联 ${MAX_INLINED_FILES} 个文件`);
			return kept;
		});
	}, []);

	return {
		images,
		files,
		notice,
		hasPayload: images.length > 0 || files.length > 0,
		addImages,
		addFile,
		removeImage: useCallback((index: number) => setImages((previous) => withoutAttachmentAt(previous, index)), []),
		removeFile: useCallback((path: string) => setFiles((previous) => withoutInlinedFile(previous, path)), []),
		say: setNotice,
		clear: useCallback(() => {
			setImages([]);
			setFiles([]);
		}, []),
		restore: useCallback((keptImages: ImageAttachment[], keptFiles: string[]) => {
			setImages(keptImages);
			setFiles(keptFiles);
		}, []),
	};
}
