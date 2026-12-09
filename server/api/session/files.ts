/** A turn's files: the diff it produced, and putting them back. */
import type { DiffPayload } from "../../../shared/types.ts";
import { diffFiles, restoreFiles } from "../../workspace/diff.ts";
import { HttpError } from "../../http/http-error.ts";
import { resolveWorkspacePath } from "../../runtime/session-pool.ts";
import type { BridgeContext, BridgeRequest } from "../context.ts";

/** Validates the review's `paths` field: workspace-relative file paths. */
function toPaths(value: unknown): string[] {
	if (value === undefined) return [];
	if (!Array.isArray(value)) throw HttpError.badRequest("paths must be an array");
	return value.map((item: unknown) => {
		if (typeof item !== "string" || item.trim().length === 0) {
			throw HttpError.badRequest("a path must be a non-empty string");
		}
		return item;
	});
}

/** The diff of the files a turn touched; `git` says whether they can be put back. */
export async function turnDiff(
	_context: BridgeContext,
	request: BridgeRequest,
): Promise<DiffPayload> {
	return diffFiles(await resolveWorkspacePath(request.cwd), toPaths(request.body.paths));
}

/** Puts the given files back to their committed state. */
export async function revertFiles(
	_context: BridgeContext,
	request: BridgeRequest,
): Promise<{ ok: true }> {
	await restoreFiles(await resolveWorkspacePath(request.cwd), toPaths(request.body.paths));
	return { ok: true };
}
