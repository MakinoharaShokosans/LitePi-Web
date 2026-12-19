/**
 * Bookkeeping for what a prompt carries besides its text: images the operator picked, pasted
 * or dropped, and workspace files the bridge reads at send time.
 *
 * The chips themselves are drawn by ComposerAttachments; the caps and the set arithmetic
 * live here so the sizing rules are one file, not spread through the JSX.
 */

import type { ImageAttachment } from "../../../api/types.ts";
import { MAX_IMAGES, MAX_INLINED_FILES } from "../../../api/constants.ts";

/** Long-edge cap for attached images: larger payloads cost tokens without adding detail. */
const MAX_IMAGE_EDGE = 1568;

function isImage(file: File): boolean {
	return file.type.startsWith("image/");
}

/** The images among the files offered, in the order they were offered. */
export function imageFiles(files: File[]): File[] {
	return files.filter(isImage);
}

/** The pasted files, when the clipboard carries an image; empty means the paste is text. */
export function pastedImages(clipboard: DataTransfer): File[] {
	const pasted = [...clipboard.files];
	return pasted.some(isImage) ? pasted : [];
}

/** Reads an image file into a base64 attachment, downscaled to MAX_IMAGE_EDGE. */
export async function toAttachment(file: File): Promise<ImageAttachment> {
	const bitmap = await createImageBitmap(file);
	const scale = Math.min(1, MAX_IMAGE_EDGE / Math.max(bitmap.width, bitmap.height));
	const canvas = document.createElement("canvas");
	canvas.width = Math.max(1, Math.round(bitmap.width * scale));
	canvas.height = Math.max(1, Math.round(bitmap.height * scale));
	const context = canvas.getContext("2d");
	if (context === null) throw new Error("this browser cannot draw to a canvas");
	const mimeType = file.type === "image/png" ? "image/png" : "image/jpeg";
	// JPEG has no alpha, so transparent pixels would turn black without a white base.
	if (mimeType === "image/jpeg") {
		context.fillStyle = "#ffffff";
		context.fillRect(0, 0, canvas.width, canvas.height);
	}
	context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
	bitmap.close();
	const dataUrl = canvas.toDataURL(mimeType, 0.9);
	return { data: dataUrl.slice(dataUrl.indexOf(",") + 1), mimeType, name: file.name };
}

/**
 * Adds `incoming` after `previous`, keeping at most `MAX_IMAGES`. `dropped` counts what did
 * not fit, so the caller can say so once instead of silently losing an image.
 */
export function mergeAttachments(
	previous: ImageAttachment[],
	incoming: ImageAttachment[],
): { kept: ImageAttachment[]; dropped: number } {
	const room = MAX_IMAGES - previous.length;
	return {
		kept: [...previous, ...incoming].slice(0, MAX_IMAGES),
		dropped: Math.max(0, incoming.length - room),
	};
}

export function withoutAttachmentAt(attachments: ImageAttachment[], index: number): ImageAttachment[] {
	return attachments.filter((_, position) => position !== index);
}

/** Adds one workspace file, unless it is already there or the list is full. */
export function withInlinedFile(inlined: string[], path: string): { kept: string[]; full: boolean } {
	if (inlined.includes(path)) return { kept: inlined, full: false };
	if (inlined.length >= MAX_INLINED_FILES) return { kept: inlined, full: true };
	return { kept: [...inlined, path], full: false };
}

export function withoutInlinedFile(inlined: string[], path: string): string[] {
	return inlined.filter((candidate) => candidate !== path);
}
