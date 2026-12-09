/**
 * The two rules the skills pane decides in code rather than in markup: the order it paints
 * the rows in, and the line it prints under a name.
 *
 * The pane is one list whose rows open a modal, so nothing about it is reachable without a
 * DOM except these helpers — the ordering that puts agent skills before project ones, and
 * the fallback that keeps a skill with no description from rendering as a blank row.
 */

import { describe, expect, it } from "vitest";
import type { SkillSource, SkillView } from "../../shared/types.ts";
import { describeSkill, groupSkills } from "../../web/src/features/settings/panes/SkillsPane.tsx";

function skill(name: string, source: SkillSource, overrides: Partial<SkillView> = {}): SkillView {
	return {
		name,
		description: `${name} 的说明`,
		path: `${source === "agent" ? "/agent" : "/project/.pi"}/skills/${name}/SKILL.md`,
		source,
		protected: source === "project",
		bytes: 120,
		problems: [],
		...overrides,
	};
}

describe("groupSkills", () => {
	it("returns two empty groups for an empty input", () => {
		expect(groupSkills([])).toEqual({ agent: [], project: [] });
	});

	it("splits the two sources and never invents a third", () => {
		const grouped = groupSkills([skill("review", "project"), skill("deploy", "agent")]);
		expect(grouped.agent.map((entry) => entry.name)).toEqual(["deploy"]);
		expect(grouped.project.map((entry) => entry.name)).toEqual(["review"]);
	});

	it("puts the agent group first in the painted order, whatever order the bridge listed", () => {
		const grouped = groupSkills([
			skill("alpha", "project"),
			skill("beta", "agent"),
			skill("gamma", "project"),
			skill("delta", "agent"),
		]);
		expect([...grouped.agent, ...grouped.project].map((entry) => entry.name)).toEqual([
			"beta",
			"delta",
			"alpha",
			"gamma",
		]);
	});

	it("sorts each group by name with localeCompare, not by code unit", () => {
		// A code-unit sort would put "Beta" (0x42) before "alpha" (0x61); a collation sort does not.
		const grouped = groupSkills([skill("zed", "agent"), skill("Beta", "agent"), skill("alpha", "agent")]);
		expect(grouped.agent.map((entry) => entry.name)).toEqual(["alpha", "Beta", "zed"]);
	});

	it("keeps the listed order for entries that share a name", () => {
		const first = skill("review", "agent", { path: "/agent/skills/review-alone/SKILL.md" });
		const second = skill("review", "agent", { path: "/agent/skills/review-bundle/SKILL.md" });
		expect(groupSkills([first, second]).agent.map((entry) => entry.path)).toEqual([first.path, second.path]);
		expect(groupSkills([second, first]).agent.map((entry) => entry.path)).toEqual([second.path, first.path]);
	});

	it("leaves the input array and its entries untouched", () => {
		const input = [skill("zzz", "agent"), skill("aaa", "project"), skill("mmm", "agent")];
		const before = input.map((entry) => entry.name);
		const grouped = groupSkills(input);
		expect(input.map((entry) => entry.name)).toEqual(before);
		expect(grouped.agent).not.toBe(input);
		expect(grouped.agent.map((entry) => entry.name)).toEqual(["mmm", "zzz"]);
		expect(grouped.project.map((entry) => entry.name)).toEqual(["aaa"]);
	});
});

describe("describeSkill", () => {
	it("prints the advertised description unchanged when there is one", () => {
		expect(describeSkill(skill("review", "agent", { description: "审查一次改动并列出风险。" }))).toBe(
			"审查一次改动并列出风险。",
		);
	});

	it("names the gap instead of going blank when the description is empty", () => {
		// An empty description is a fact worth reporting: pi advertises nothing to the model.
		const line = describeSkill(skill("review", "agent", { description: "" }));
		expect(line).not.toBe("");
		expect(line).toContain("没有描述");
	});

	it("gives both sources the same fallback, so the row line does not depend on where it came from", () => {
		const empty = { description: "" };
		expect(describeSkill(skill("review", "agent", empty))).toBe(describeSkill(skill("review", "project", empty)));
	});
});
