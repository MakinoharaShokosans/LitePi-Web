/**
 * @vitest-environment jsdom
 *
 * The idle screen draws three starters and nothing else.
 *
 * It used to draw four more buttons — resume, new, discard the empty conversation, another
 * project — that asked what the rail already answers, from a card that could not say which
 * project they applied to. This test is what keeps them from coming back: the only buttons left
 * are the starters, which write a draft instead of starting a process, and the line under them
 * is the state the console is actually in.
 */

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ProjectSessions, SessionState } from "../../web/src/api/types.ts";
import { initialState, type ConsoleState } from "../../web/src/state/model/types.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** The state the component reads; the provider is mocked away, it is not what is under test. */
let current: ConsoleState = initialState;

vi.mock("../../web/src/state/console-store.tsx", () => ({
	useConsole: () => ({ state: current, setDraft: () => undefined }),
}));

const { EmptyTranscript } = await import("../../web/src/features/stream/empty/EmptyTranscript.tsx");

function session(overrides: Partial<SessionState> = {}): SessionState {
	return {
		sessionId: "s1", sessionFile: "/sessions/old.jsonl", thinkingLevel: "off",
		isStreaming: false, isCompacting: false, autoCompactionEnabled: true,
		messageCount: 0, pendingMessageCount: 0,
		...overrides,
	};
}

const project: ProjectSessions = {
	cwd: "/work",
	name: "work",
	exists: true,
	sessions: [{
		path: "/sessions/old.jsonl",
		id: "s1",
		cwd: "/work",
		preview: "先说一句",
		messageCount: 2,
		updatedAt: "2025-01-01T00:00:00.000Z",
	}],
};

let unmount: (() => void) | null = null;

/** Paints the idle screen for one state and returns the host it painted into. */
function mount(state: ConsoleState): HTMLElement {
	current = state;
	const host = document.createElement("div");
	document.body.append(host);
	const root = createRoot(host);
	act(() => {
		root.render(createElement(EmptyTranscript));
	});
	unmount = () => {
		act(() => root.unmount());
		host.remove();
	};
	return host;
}

function labels(host: HTMLElement): string[] {
	return [...host.querySelectorAll("button")].map((button) => button.textContent?.trim() ?? "");
}

afterEach(() => {
	unmount?.();
	unmount = null;
});

describe("the idle screen", () => {
	it("offers the three starters and no second set of navigation buttons", () => {
		const host = mount({ ...initialState, project: { cwd: "/work", name: "work" }, session: session() });

		// 探索/检查/排查 fill the draft; anything else here would be a button the rail already has.
		expect(labels(host)).toEqual(["探索项目结构", "检查近期改动", "定位并排查问题"]);
		expect(host.textContent).toContain("当前工作区 · work");
	});

	it("says a deleted conversation left the project open, not that the project is empty", () => {
		// What a delete now paints: the project and its session list, no conversation on screen.
		const host = mount({ ...initialState, project: { cwd: "/work", name: "work" }, projects: [project], session: null });

		expect(host.textContent).toContain("这个工作区有 1 个会话");
		expect(host.textContent).not.toContain("这个项目还没有会话");
	});

	it("asks for a directory when there is no project at all", () => {
		const host = mount(initialState);

		expect(host.textContent).toContain("还没有项目");
		// No project: no workspace name to claim and nothing to resume.
		expect(host.textContent).not.toContain("当前工作区");
	});
});
