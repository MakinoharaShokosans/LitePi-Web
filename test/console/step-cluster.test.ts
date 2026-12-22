import { describe, expect, it } from "vitest";
import type { TimelineEntry, ToolCallView } from "../../web/src/api/types.ts";
import { clusterRows, toRows } from "../../web/src/features/stream/InferenceStream.tsx";
import { foldDelivery } from "../../web/src/features/stream/turn/rows.ts";

const tool = (id: string, status: ToolCallView["status"] = "ok"): TimelineEntry => ({
	id,
	kind: "tool",
	tool: { id, name: "bash", summary: `echo ${id}`, argumentsText: "{}", output: "", status },
});
const answer: TimelineEntry = { id: "answer", kind: "markdown", text: "完成" };

function rowsOf(entries: TimelineEntry[]) {
	return toRows(entries);
}

describe("tool call ellipsis", () => {
	it("folds even one completed call behind an expandable ellipsis", () => {
		const rows = rowsOf([tool("done")]);
		expect(rows).toHaveLength(1);
		expect(rows[0]?.kind).toBe("cluster");
		if (rows[0]?.kind === "cluster") expect(rows[0].rows).toHaveLength(1);
	});

	it("keeps an in-flight call visible between completed calls", () => {
		const rows = rowsOf([tool("before"), tool("now", "running"), tool("after")]);
		expect(rows.map((row) => row.kind)).toEqual(["cluster", "entry", "cluster"]);
		if (rows[1]?.kind === "entry" && rows[1].entry.kind === "tool") {
			expect(rows[1].entry.tool.status).toBe("running");
		} else throw new Error("live tool was hidden");
	});

	it("keeps the answer outside the ellipsis", () => {
		expect(rowsOf([tool("one"), tool("two"), answer]).map((row) => row.kind)).toEqual(["cluster", "entry"]);
	});

	it("folds completed work in older turns to the same ellipsis", () => {
		const rows = foldDelivery(rowsOf([tool("one"), tool("two"), answer]));
		expect(rows.map((row) => row.kind)).toEqual(["work", "entry"]);
	});

	it("keeps a live call visible even if an older turn is folded to its delivery", () => {
		const rows = foldDelivery(rowsOf([tool("now", "running"), answer]));
		expect(rows.map((row) => row.kind)).toEqual(["entry", "entry"]);
		if (rows[0]?.kind !== "entry" || rows[0].entry.kind !== "tool") throw new Error("live call was hidden");
		expect(rows[0].entry.tool.status).toBe("running");
	});

	it("keeps failures inside the folded work, available when opened", () => {
		const rows = rowsOf([tool("failed", "error")]);
		const folded = rows[0];
		if (folded?.kind !== "cluster") throw new Error("failed tool was not folded");
		expect(folded.rows).toHaveLength(1);
		expect(folded.counts.failed).toBe(1);
	});
});
