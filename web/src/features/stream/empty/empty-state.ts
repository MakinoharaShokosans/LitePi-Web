/**
 * What the idle screen says about the workspace it is standing in.
 *
 * One line, chosen from the state instead of drawn beside a button that answers the same
 * question: the rail already holds ＋, the project rows and the session rows, so the empty
 * screen only has to say which of those it is waiting for. Kept out of the component so the
 * three states can be read without a DOM.
 */

import type { PreflightChange } from "../../../api/types.ts";
import type { ConsoleState } from "../../../state/model/types.ts";

/**
 * A project the bridge pruned, or one it took its sessions off, is why this screen may be
 * emptier than the operator remembers. Said once, with where the conversations went.
 */
export function movedToTrash(changes: readonly PreflightChange[]): boolean {
	return changes.some((change) => change.kind === "sessions_trashed" || change.kind === "workspace_pruned");
}

export const TRASHED_NOTE = "控制台移除了目录已不存在的项目，这些项目的对话已移入回收站文件夹，可以恢复。";

/** The line under the canvas: what is open, and what would open it. */
export function emptyStateLine(state: ConsoleState): string {
	const cwd = state.project?.cwd;
	if (cwd === undefined) return "还没有项目 · 用侧栏的 ＋ 添加一个目录";
	const session = state.session;
	if (session === null) {
		// Deleting the conversation on screen leaves the project open and nothing in it: this is
		// the difference between "the project is empty" and "nobody chose a conversation yet".
		const held = state.projects.find((project) => project.cwd === cwd)?.sessions.length ?? 0;
		return held === 0
			? "这个项目还没有会话 · 用侧栏的 ＋ 或 Ctrl+N 新建"
			: `这个工作区有 ${held} 个会话 · 在侧栏选一个继续`;
	}
	if (state.process === "stopped") return "这个会话可以直接发送消息";
	return session.messageCount === 0
		? "先选模型和思考强度，再写第一条消息"
		: "这个会话还没有回合";
}
