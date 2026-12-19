/**
 * What the idle screen says, one line per state.
 *
 * The screen has one sentence and no buttons, so the sentence is the whole affordance: it has to
 * name the thing that is missing without pointing at a control the rail already draws. The state
 * that had no line until now is a project with conversations in it and nothing on screen — what a
 * delete leaves behind — and it used to read "这个项目还没有会话", which was false.
 */

import { describe, expect, it } from "vitest";
import type { ProjectSessions, SessionState } from "../../web/src/api/types.ts";
import { emptyStateLine } from "../../web/src/features/stream/empty/empty-state.ts";
import { initialState, type ConsoleState } from "../../web/src/state/model/types.ts";

const CWD = "/work";

function session(overrides: Partial<SessionState> = {}): SessionState {
	return {
		sessionId: "s1", sessionFile: "/sessions/old.jsonl", thinkingLevel: "off",
		isStreaming: false, isCompacting: false, autoCompactionEnabled: true,
		messageCount: 0, pendingMessageCount: 0,
		...overrides,
	};
}

/** A project row as the sidebar holds it: only the count matters to the line. */
function project(sessions: number): ProjectSessions {
	return {
		cwd: CWD,
		name: "work",
		exists: true,
		sessions: Array.from({ length: sessions }, (_, index) => ({
			path: `/sessions/${index}.jsonl`,
			id: `s${index}`,
			cwd: CWD,
			preview: `第 ${index} 个会话`,
			messageCount: 2,
			updatedAt: "2025-01-01T00:00:00.000Z",
		})),
	};
}

function consoleState(overrides: Partial<ConsoleState> = {}): ConsoleState {
	return { ...initialState, project: { cwd: CWD, name: "work" }, session: session(), ...overrides };
}

describe("the line under the empty canvas", () => {
	it("asks for a directory when there is no project", () => {
		expect(emptyStateLine(consoleState({ project: null, session: null }))).toContain("添加一个目录");
	});

	it("offers a new conversation in a project that has never held one", () => {
		const line = emptyStateLine(consoleState({ session: null, projects: [project(0)] }));
		expect(line).toContain("还没有会话");
		expect(line).toContain("Ctrl+N");
	});

	it("counts the conversations a delete left behind instead of calling the project empty", () => {
		// Deleting the conversation on screen no longer lands on the next one, so this is the
		// state the operator actually sees: the project is not empty, it just has nothing open.
		const line = emptyStateLine(consoleState({ session: null, projects: [project(3)] }));
		expect(line).toContain("3 个会话");
		expect(line).toContain("侧栏选一个");
		expect(line).not.toContain("还没有会话");
	});

	it("keeps the empty state actionable without exposing process lifecycle", () => {
		expect(emptyStateLine(consoleState({ process: "stopped" }))).toBe("这个会话可以直接发送消息");
	});

	it("says what a started conversation with no turn in it is waiting for", () => {
		const line = emptyStateLine(consoleState({ process: "running", session: session({ messageCount: 0 }) }));
		expect(line).toContain("先选模型和思考强度");
	});

	it("stops promising a first message once the conversation holds turns on disk", () => {
		const line = emptyStateLine(consoleState({ process: "running", session: session({ messageCount: 6 }) }));
		expect(line).toContain("还没有回合");
	});
});
