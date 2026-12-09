/**
 * @vitest-environment jsdom
 *
 * The sidebar's project group: what a row shows, and which callback a click reaches.
 * It is memoized on these props, so the props themselves are part of the contract.
 */

import { createElement } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import type { SessionSummary } from "../../web/src/api/types.ts";
import {
	type MenuTarget,
	type ProjectEntry,
	ProjectGroup,
	type ProjectGroupProps,
	worstFlagOf,
} from "../../web/src/features/sidebar/tree/ProjectGroup.tsx";
import type { SessionFlag } from "../../web/src/state/console-store.tsx";

// React only narrates warnings out of act() when the test environment says it may.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function session(path: string, overrides: Partial<SessionSummary> = {}): SessionSummary {
	return {
		path,
		id: path.replace("sessions/", "").replace(".jsonl", ""),
		cwd: "/work",
		preview: `preview of ${path}`,
		messageCount: 3,
		updatedAt: new Date().toISOString(),
		...overrides,
	};
}

function group(overrides: Partial<ProjectGroupProps> = {}): ProjectGroupProps {
	const entry: ProjectEntry = {
		cwd: "/work",
		name: "work",
		exists: true,
		running: true,
		busy: false,
		live: 1,
		sessions: [session("/sessions/a.jsonl"), session("/sessions/b.jsonl", { name: "named session" })],
	};
	return {
		entry,
		expanded: true,
		active: true,
		activeSessionPath: "/sessions/a.jsonl",
		flags: {},
		projectMenuOpen: false,
		sessionMenuPath: null,
		onToggle: vi.fn(),
		onActivate: vi.fn(),
		onStartSession: vi.fn(),
		onSwitchSession: vi.fn(),
		onOpenMenu: vi.fn<(rect: DOMRect, target: MenuTarget) => void>(),
		onCloseMenu: vi.fn(),
		...overrides,
	};
}

function mount(props: ProjectGroupProps): { container: HTMLElement; unmount: () => void } {
	const container = document.createElement("div");
	document.body.append(container);
	const root = createRoot(container);
	act(() => root.render(createElement(ProjectGroup, props)));
	return {
		container,
		unmount: () => {
			act(() => root.unmount());
			container.remove();
		},
	};
}

function titles(container: HTMLElement): string[] {
	return [...container.querySelectorAll("span")].flatMap((span) =>
		span.className.includes("sessionTitle") ? [span.textContent ?? ""] : [],
	);
}

describe("a project row", () => {
	it("lists its sessions, named ones by name and the rest by preview", () => {
		const view = mount(group());
		expect(titles(view.container)).toEqual(["preview of /sessions/a.jsonl", "named session"]);
		view.unmount();
	});

	it("marks the painted session and the active workspace", () => {
		const view = mount(group());
		// Project row, then the painted session, then the session that is not painted.
		const rows = [...view.container.querySelectorAll("[data-menu-open]")];
		expect(rows.map((row) => row.getAttribute("data-active"))).toEqual(["true", "true", "false"]);
		view.unmount();
	});

	it("hides the sessions of a collapsed project", () => {
		const view = mount(group({ expanded: false }));
		expect(titles(view.container)).toEqual([]);
		view.unmount();
	});

	it("offers a new session when the project has none yet", () => {
		const view = mount(group({ entry: { ...group().entry, sessions: [] } }));
		expect(view.container.textContent).toContain("+ 新建会话");
		view.unmount();
	});
});

describe("clicks", () => {
	it("switches to the session that was clicked", () => {
		const props = group();
		const view = mount(props);
		const target = [...view.container.querySelectorAll("button")].find(
			(button) => button.className.includes("sessionMain") && button.textContent?.includes("named session"),
		);
		act(() => target?.click());
		expect(props.onSwitchSession).toHaveBeenCalledWith("/work", "/sessions/b.jsonl");
		view.unmount();
	});

	it("toggles the project with the state it is collapsing from", () => {
		const props = group({ expanded: true });
		const view = mount(props);
		const chevron = view.container.querySelector("button[aria-expanded]");
		act(() => (chevron as HTMLElement).click());
		expect(props.onToggle).toHaveBeenCalledWith("/work", true);
		view.unmount();
	});

	it("opens the project menu at the clicked button", () => {
		const props = group();
		const view = mount(props);
		const more = view.container.querySelector("[data-more-btn='true']");
		act(() => (more as HTMLElement).click());
		expect(props.onOpenMenu).toHaveBeenCalledWith(expect.anything(), {
			kind: "project",
			cwd: "/work",
			name: "work",
		});
		view.unmount();
	});

	it("opens the session menu for the row that was clicked", () => {
		const props = group();
		const view = mount(props);
		const more = [...view.container.querySelectorAll("button")].find((button) =>
			button.className.includes("sessionMoreBtn"),
		);
		act(() => (more as HTMLElement).click());
		expect(props.onOpenMenu).toHaveBeenCalledWith(expect.anything(), {
			kind: "session",
			cwd: "/work",
			path: "/sessions/a.jsonl",
			title: "preview of /sessions/a.jsonl",
		});
		view.unmount();
	});

	it("closes an open menu instead of reopening it", () => {
		const props = group({ projectMenuOpen: true });
		const view = mount(props);
		act(() => (view.container.querySelector("[data-more-btn='true']") as HTMLElement).click());
		expect(props.onCloseMenu).toHaveBeenCalled();
		expect(props.onOpenMenu).not.toHaveBeenCalled();
		view.unmount();
	});
});

describe("background work", () => {
	const running: SessionFlag = { state: "running", at: 1, cwd: "/work" };
	const failed: SessionFlag = { state: "error", at: 1, cwd: "/work" };

	it("shows a dot for a session running in the background", () => {
		const view = mount(group({ flags: { "/sessions/b.jsonl": running } }));
		expect(view.container.querySelector("[title='会话运行中']")).not.toBeNull();
		view.unmount();
	});

	it("shows how a background run ended", () => {
		const view = mount(group({ flags: { "/sessions/b.jsonl": failed } }));
		expect(view.container.querySelector("[title='上一次运行失败']")).not.toBeNull();
		view.unmount();
	});

	it("hides the flag of the session being painted", () => {
		// A flag only says something about a session you are not looking at.
		const view = mount(group({ flags: { "/sessions/a.jsonl": running } }));
		expect(view.container.querySelector("[title='会话运行中']")).toBeNull();
		view.unmount();
	});
});

describe("worstFlagOf", () => {
	const flags: Record<string, SessionFlag> = {
		"/sessions/a.jsonl": { cwd: "/work", state: "done", at: 1 },
		"/sessions/b.jsonl": { cwd: "/work", state: "error", at: 2 },
	};

	it("shows the run in progress over anything else", () => {
		expect(worstFlagOf(group().entry, null, { ...flags, "/sessions/b.jsonl": { cwd: "/work", state: "running", at: 3 } })).toBe(
			"running",
		);
	});

	it("reports a failure over a plain finish", () => {
		expect(worstFlagOf(group().entry, null, flags)).toBe("error");
	});

	it("ignores the session on screen, which shows its own state", () => {
		expect(worstFlagOf(group().entry, "/sessions/b.jsonl", flags)).toBe("done");
	});

	it("says nothing when no background session has a state", () => {
		expect(worstFlagOf(group().entry, null, {})).toBeUndefined();
	});
});
