/** One prompt into a session, including the images and inlined files it may carry. */
import { inlineFile, type InlinedFile } from "../../workspace/files.ts";
import { HttpError } from "../../http/http-error.ts";
import { resolveWorkspacePath } from "../../workspace/paths.ts";
import type { BridgeContext, BridgeRequest } from "../context.ts";

import { MAX_IMAGES, MAX_INLINED_FILES } from "../../../shared/constants.ts";

const MAX_IMAGE_BASE64_CHARS = 8_000_000;

interface RawImage {
	type: "image";
	data: string;
	mimeType: string;
}

/** Validates the prompt's image payload at the wire boundary. */
function toImages(value: unknown): RawImage[] {
	if (value === undefined) return [];
	if (!Array.isArray(value)) throw HttpError.badRequest("images must be an array");
	if (value.length > MAX_IMAGES) throw HttpError.badRequest(`at most ${MAX_IMAGES} images per prompt`);

	return value.map((item: unknown) => {
		if (typeof item !== "object" || item === null) throw HttpError.badRequest("an image must be an object");
		const { data, mimeType } = item as { data?: unknown; mimeType?: unknown };
		if (typeof data !== "string" || data.length === 0) throw HttpError.badRequest("an image needs base64 data");
		if (data.length > MAX_IMAGE_BASE64_CHARS) throw HttpError.tooLarge("an image is too large");
		if (typeof mimeType !== "string" || !mimeType.startsWith("image/")) {
			throw HttpError.badRequest("an image needs an image/* mimeType");
		}
		return { type: "image", data, mimeType };
	});
}

/** Validates the prompt's `files` field: workspace-relative paths to inline. */
function toFilePaths(value: unknown): string[] {
	if (value === undefined) return [];
	if (!Array.isArray(value)) throw HttpError.badRequest("files must be an array");
	if (value.length > MAX_INLINED_FILES) throw HttpError.badRequest(`at most ${MAX_INLINED_FILES} files per prompt`);

	return value.map((item: unknown) => {
		if (typeof item !== "string" || item.trim().length === 0) throw HttpError.badRequest("a file needs a path");
		return item;
	});
}

/**
 * Turns inlined files into prompt text, in the same `<file>` shape pi's own CLI
 * uses for `@file` arguments, so the model sees one consistent format.
 */
function inlineToText(file: InlinedFile): { text: string; image?: RawImage } {
	if (file.kind === "image") {
		const image: RawImage = { type: "image", data: file.image.data, mimeType: file.image.mimeType };
		return { text: `<file name="${file.path}"></file>`, image };
	}
	return { text: `<file name="${file.path}">\n${file.text}\n</file>` };
}

export async function prompt(context: BridgeContext, request: BridgeRequest): Promise<{ ok: true }> {
	const message = typeof request.body.message === "string" ? request.body.message : "";
	const images = toImages(request.body.images);
	const paths = toFilePaths(request.body.files);
	if (message.trim().length === 0 && images.length === 0 && paths.length === 0) {
		throw HttpError.badRequest("message is required");
	}

	const behavior = request.body.behavior === "steer" || request.body.behavior === "followUp"
		? request.body.behavior
		: undefined;
	// Everything the bridge can refuse is refused before a process is touched: an attachment
	// that is missing or too big must not leave a pi running for the idle hour.
	const cwd = await resolveWorkspacePath(request.cwd);
	const inlined = await Promise.all(paths.map((path) => inlineFile(cwd, path)));
	const parts = inlined.map(inlineToText);
	const text = [message.trim(), ...parts.map((part) => part.text)].filter((part) => part.length > 0).join("\n\n");
	const allImages = [...images, ...parts.flatMap((part) => (part.image === undefined ? [] : [part.image]))];
	if (allImages.length > MAX_IMAGES) throw HttpError.badRequest(`at most ${MAX_IMAGES} images per prompt`);

	// Only a steer or a follow-up names a behavior; a plain prompt leaves the field off.
	const streaming = behavior === undefined ? {} : { streamingBehavior: behavior };
	const entry = await context.pool.open(request.cwd, request.session);
	await entry.pi.send({
		type: "prompt",
		message: text,
		...(allImages.length > 0 ? { images: allImages } : {}),
		...streaming,
	});
	return { ok: true };
}
