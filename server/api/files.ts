import type { FileEntry, FsListing } from "../../shared/types.ts";
import { listFiles } from "../workspace/files.ts";
import { browseDirectory } from "../workspace/fs-browse.ts";
import { resolveWorkspacePath } from "../runtime/session-pool.ts";
import type { BridgeContext, BridgeRequest } from "./context.ts";

/** The `@` completion list; it needs a directory, not a pi process. */
export async function files(request: BridgeRequest): Promise<{ files: FileEntry[]; truncated: boolean }> {
	return listFiles(await resolveWorkspacePath(request.cwd));
}

/**
 * One directory on the bridge host, for 添加项目. The browser sends a path it got from this
 * endpoint (or typed); it never joins one itself, because only the bridge knows whether
 * this machine says `C:\` or `/`.
 */
export async function browse(context: BridgeContext, request: BridgeRequest): Promise<FsListing> {
	const path = typeof request.body.path === "string" ? request.body.path : null;
	return browseDirectory(path);
}
