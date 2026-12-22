import { execFile, spawn } from "node:child_process";
import { win32 } from "node:path";
import { pathToFileURL } from "node:url";
import type { FileEntry, FsListing } from "../../shared/types.ts";
import { HttpError } from "../http/http-error.ts";
import { listFiles } from "../workspace/files.ts";
import { browseDirectory } from "../workspace/fs-browse.ts";
import { resolveWorkspacePath } from "../workspace/paths.ts";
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

/** Open only a workspace already known to this bridge, never a browser-supplied command. */
export async function openFolder(context: BridgeContext, request: BridgeRequest): Promise<{ ok: true }> {
	const cwd = await resolveWorkspacePath(request.cwd);
	if (cwd !== context.config.cwd && !context.pool.list().some((workspace) => workspace.cwd === cwd)) {
		throw HttpError.refused("只能打开已登记的项目目录");
	}

	if (process.platform === "win32") {
		// Explorer hands off to the desktop shell; its exit code is not a reliable result.
		const explorer = win32.join(process.env.SystemRoot ?? "C:\\Windows", "explorer.exe");
		await new Promise<void>((resolve, reject) => {
			const child = spawn(explorer, [cwd], { detached: true, stdio: "ignore" });
			child.once("error", reject);
			child.once("spawn", () => {
				child.unref();
				resolve();
			});
		}).catch(() => { throw new HttpError(502, "无法启动 Windows 文件资源管理器"); });
	} else if (process.platform === "linux" || process.platform === "darwin") {
		const [command, args] = process.platform === "linux"
			? ["gio", ["open", pathToFileURL(cwd).href]] as const
			: ["open", [cwd]] as const;
		await new Promise<void>((resolve, reject) => {
			execFile(command, args, { timeout: 5000 }, (error) => error ? reject(error) : resolve());
		}).catch(() => { throw new HttpError(502, "无法在 Bridge 主机打开目录，请确认它运行在桌面会话中"); });
	} else {
		throw new HttpError(501, "Bridge 主机不支持打开文件管理器");
	}
	return { ok: true };
}
