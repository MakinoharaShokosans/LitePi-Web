/**
 * How the skills tab orders two sources into one list.
 *
 * The pane paints agent skills above project skills, each group by name, so this helper is
 * where that order is decided — including the promise that the array it is handed keeps its
 * own order for equal names and is never mutated.
 */

import { describe, expect, it } from "vitest";
import type { SkillSource, SkillView } from "../shared/types.ts";
import { groupSkills } from "../web/src/features/settings/SkillsSection.tsx";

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
