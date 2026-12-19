/**
 * The composer's arithmetic, away from its JSX: which key does what while a list is open, which
 * rows a draft is asking for, what accepting one does to the draft, and what a prompt carries
 * besides its text.
 *
 * These are the rules a reader feels and never sees. Enter that sends instead of accepting is a
 * prompt sent half-written; a mention accepted without a trailing space is a filename glued to
 * the next word; an attachment list that silently drops the ninth image is a picture the
 * operator believes they sent.
 */

import { describe, expect, it } from "vitest";
import type { CommandInfo, FileEntry, ImageAttachment } from "../../web/src/api/types.ts";
import {
	buildMentionCandidates,
	buildSlashCandidates,
	FILE_CACHE_MS,
	mentionQuery,
	slashQuery,
	withAcceptedMention,
	withInsertedToken,
	withoutMentionToken,
} from "../../web/src/features/stream/composer/completion.ts";
import {
	imageFiles,
	mergeAttachments,
	pastedImages,
	withInlinedFile,
	withoutAttachmentAt,
	withoutInlinedFile,
} from "../../web/src/features/stream/composer/attachments.ts";
import { LOCAL_COMMANDS, runLocalCommand } from "../../web/src/features/stream/composer/commands.ts";
import { MAX_IMAGES, MAX_INLINED_FILES } from "../../web/src/api/constants.ts";
import { resolveComposerKey } from "../../web/src/features/stream/composer/keyboard.ts";

const key = (name: string, shiftKey = false, mentionCount = 0, commandCount = 0) =>
	resolveComposerKey({ key: name, shiftKey, mentionCount, commandCount });

const command = (name: string, description = "", source: CommandInfo["source"] = "prompt"): CommandInfo => ({
	name,
	description,
	source,
});

const file = (path: string, isDir = false): FileEntry => ({ path, isDir });

const attachment = (name: string): ImageAttachment => ({ data: "AAAA", mimeType: "image/png", name });

describe("a keystroke while the / list is open", () => {
	it("accepts the highlighted command on Enter instead of sending the draft", () => {
		// The draft is `/com`, half a command: sending it would ask pi to run a word.
		expect(key("Enter", false, 0, 3)).toEqual({ type: "accept-command" });
	});

	it("accepts on Tab and steps with the arrows", () => {
		expect(key("Tab", false, 0, 3)).toEqual({ type: "accept-command" });
		expect(key("ArrowDown", false, 0, 3)).toEqual({ type: "step", delta: 1 });
		expect(key("ArrowUp", false, 0, 3)).toEqual({ type: "step", delta: -1 });
	});

	it("closes on Escape", () => {
		expect(key("Escape", false, 0, 3)).toEqual({ type: "dismiss" });
	});

	it("leaves Shift+Enter as a newline", () => {
		expect(key("Enter", true, 0, 3)).toEqual({ type: "ignore" });
	});
});

describe("a keystroke while the @ list is open", () => {
	it("accepts the highlighted file on Enter", () => {
		expect(key("Enter", false, 2, 0)).toEqual({ type: "accept-mention" });
	});

	it("inlines the file on Shift+Tab and accepts on Tab", () => {
		expect(key("Tab", true, 2, 0)).toEqual({ type: "inline-mention" });
		expect(key("Tab", false, 2, 0)).toEqual({ type: "accept-mention" });
	});

	it("wins over the command list when both could be open", () => {
		// One step action serves whichever list is showing: the mention is the more specific ask.
		expect(key("ArrowDown", false, 2, 3)).toEqual({ type: "step", delta: 1 });
		expect(key("Enter", false, 2, 3)).toEqual({ type: "accept-mention" });
	});
});

describe("a keystroke with nothing open", () => {
	it("sends on Enter and leaves Shift+Enter to the field", () => {
		expect(key("Enter")).toEqual({ type: "send" });
		expect(key("Enter", true)).toEqual({ type: "ignore" });
	});

	it("ignores everything else", () => {
		expect(key("ArrowDown")).toEqual({ type: "ignore" });
		expect(key("Tab")).toEqual({ type: "ignore" });
		expect(key("a")).toEqual({ type: "ignore" });
	});
});

describe("the token a draft is asking for", () => {
	it("reads a command only while the first word is being typed", () => {
		expect(slashQuery("/")).toBe("");
		expect(slashQuery("/Mo")).toBe("mo");
		// A space ends the command: `/compact 现在` is a prompt, not a command being typed.
		expect(slashQuery("/compact 现在")).toBeUndefined();
		expect(slashQuery("请压缩")).toBeUndefined();
	});

	it("reads a mention only at the end of the draft, after a space or the start", () => {
		expect(mentionQuery("@")).toBe("");
		expect(mentionQuery("看看 @src/ma")).toBe("src/ma");
		expect(mentionQuery("@SRC")).toBe("src");
		// An email is not a mention: the token has to start the draft or follow a space.
		expect(mentionQuery("mail@host")).toBeUndefined();
		expect(mentionQuery("@src done")).toBeUndefined();
	});
});

describe("the / rows", () => {
	it("offers the console's own commands first, then pi's", () => {
		const rows = buildSlashCandidates([command("review", "评审改动")], "", false);

		expect(rows.map((row) => row.key)).toEqual(["new", "compact", "clear", "review"]);
	});

	it("does not list a command twice when pi reports one of the console's own", () => {
		const rows = buildSlashCandidates([command("new", "pi 的 new")], "", false);

		// The console answers /new itself: a second row would run the same thing twice.
		expect(rows.filter((row) => row.key === "new")).toHaveLength(1);
		expect(rows[0]?.description).toBe("新建会话");
	});

	it("matches on the name or the description, and stops at seven rows", () => {
		const many = Array.from({ length: 10 }, (_, index) => command(`cmd${index}`, `第 ${index} 个`));

		expect(buildSlashCandidates(many, "cmd1", false).map((row) => row.key)).toEqual(["cmd1"]);
		expect(buildSlashCandidates(many, "第 3 个", false).map((row) => row.key)).toEqual(["cmd3"]);
		expect(buildSlashCandidates(many, "", false)).toHaveLength(7);
	});

	it("marks a skill as one", () => {
		const rows = buildSlashCandidates([command("deploy", "上线", "skill")], "deploy", false);

		expect(rows[0]?.description).toBe("上线 · skill");
	});

	it("offers nothing once the list is dismissed", () => {
		expect(buildSlashCandidates([command("review")], "re", true)).toEqual([]);
	});
});

describe("the @ rows", () => {
	const files = [file("src/main.ts"), file("src/lib", true), file("README.md")];

	it("labels a directory with a trailing slash", () => {
		const rows = buildMentionCandidates(files, "src", false);

		expect(rows.map((row) => row.label)).toEqual(["@src/main.ts", "@src/lib/"]);
		expect(rows[1]?.isDir).toBe(true);
	});

	it("matches a subsequence, which is how a long path gets typed", () => {
		// `rdme` is not a substring of README.md; it is a subsequence, and that is the point.
		expect(buildMentionCandidates(files, "rdme", false).map((row) => row.path)).toEqual(["README.md"]);
	});

	it("offers everything on a bare @, and stops at eight rows", () => {
		const many = Array.from({ length: 12 }, (_, index) => file(`f${index}.ts`));

		expect(buildMentionCandidates(many, "", false)).toHaveLength(8);
		expect(buildMentionCandidates(files, undefined, false)).toEqual([]);
		expect(buildMentionCandidates(files, "src", true)).toEqual([]);
	});

	it("keeps the file listing for fifteen seconds of keystrokes", () => {
		// A product number: the `@` list is fetched once per workspace, not once per character.
		expect(FILE_CACHE_MS).toBe(15_000);
	});
});

describe("accepting a row edits the draft", () => {
	it("puts a command after a space, not glued to the word before it", () => {
		expect(withInsertedToken("看看这个", "/compact")).toBe("看看这个 /compact");
		expect(withInsertedToken("看看这个 ", "/compact")).toBe("看看这个 /compact");
		expect(withInsertedToken("", "/compact")).toBe("/compact");
	});

	it("replaces the @token with the path, a directory keeping its slash", () => {
		expect(withAcceptedMention("看看 @src/ma", { path: "src/main.ts", label: "@src/main.ts", isDir: false })).toBe(
			"看看 @src/main.ts ",
		);
		expect(withAcceptedMention("@li", { path: "src/lib", label: "@src/lib/", isDir: true })).toBe("@src/lib/");
	});

	it("drops the token an inlined file came from, so the prompt does not name it twice", () => {
		expect(withoutMentionToken("读一下 @src/ma")).toBe("读一下");
		expect(withoutMentionToken("@src")).toBe("");
		expect(withoutMentionToken("没有 token")).toBe("没有 token");
	});

	it("leaves a mention the operator already accepted alone", () => {
		// Accepting a row writes `@path ` with a space, and that space is the difference between a
		// token being typed and a file the operator has named: inlining removes the first, not
		// the second.
		expect(withoutMentionToken("读一下 @src/main.ts ")).toBe("读一下 @src/main.ts");
	});
});

describe("the console's own commands", () => {
	it("are new, compact and clear", () => {
		expect(LOCAL_COMMANDS.map((entry) => entry.name)).toEqual(["new", "compact", "clear"]);
	});

	it("clear only empties the field", () => {
		const calls: string[] = [];
		const ran = runLocalCommand("clear", {
			clearDraft: () => calls.push("clear"),
			newSession: () => calls.push("new"),
			compact: () => calls.push("compact"),
		});

		expect(ran).toBe(true);
		expect(calls).toEqual(["clear"]);
	});

	it("new empties the field and starts a session, in that order", () => {
		const calls: string[] = [];
		runLocalCommand("new", {
			clearDraft: () => calls.push("clear"),
			newSession: () => calls.push("new"),
			compact: () => calls.push("compact"),
		});

		// A leftover draft would be sent into the session that was just left.
		expect(calls).toEqual(["clear", "new"]);
	});

	it("leaves anything else to pi", () => {
		const calls: string[] = [];
		const ran = runLocalCommand("review", {
			clearDraft: () => calls.push("clear"),
			newSession: () => calls.push("new"),
			compact: () => calls.push("compact"),
		});

		expect(ran).toBe(false);
		expect(calls).toEqual([]);
	});
});

describe("what a prompt carries", () => {
	const png = new File(["x"], "a.png", { type: "image/png" });
	const text = new File(["x"], "notes.txt", { type: "text/plain" });

	it("keeps the images and drops the rest, in the order they were offered", () => {
		expect(imageFiles([png, text, png]).map((entry) => entry.name)).toEqual(["a.png", "a.png"]);
	});

	it("reads a paste as pictures only when the clipboard carries one", () => {
		const images = { files: [png] } as unknown as DataTransfer;
		const words = { files: [text] } as unknown as DataTransfer;

		expect(pastedImages(images).map((entry) => entry.name)).toEqual(["a.png"]);
		// A text paste belongs in the field, not in the attachment row.
		expect(pastedImages(words)).toEqual([]);
	});

	it("caps the row at eight and says how many did not fit", () => {
		const previous = [attachment("1"), attachment("2")];
		const incoming = Array.from({ length: 7 }, (_, index) => attachment(`in${index}`));
		const merged = mergeAttachments(previous, incoming);

		expect(merged.kept).toHaveLength(MAX_IMAGES);
		expect(MAX_IMAGES).toBe(8);
		// Two in, seven offered, six kept: the count is what the operator is told.
		expect(merged.dropped).toBe(1);
	});

	it("drops nothing when the row has room", () => {
		expect(mergeAttachments([attachment("1")], [attachment("2")])).toEqual({
			kept: [attachment("1"), attachment("2")],
			dropped: 0,
		});
	});

	it("removes the chip that was clicked, not the one at the end", () => {
		const kept = withoutAttachmentAt([attachment("a"), attachment("b"), attachment("c")], 1);

		expect(kept.map((entry) => entry.name)).toEqual(["a", "c"]);
	});

	it("adds an inlined file once, and refuses past the cap", () => {
		expect(withInlinedFile([], "src/main.ts")).toEqual({ kept: ["src/main.ts"], full: false });
		expect(withInlinedFile(["src/main.ts"], "src/main.ts")).toEqual({ kept: ["src/main.ts"], full: false });

		const full = Array.from({ length: MAX_INLINED_FILES }, (_, index) => `f${index}.ts`);
		expect(withInlinedFile(full, "src/main.ts")).toEqual({ kept: full, full: true });
	});

	it("removes the inlined file that was named", () => {
		expect(withoutInlinedFile(["a.ts", "b.ts"], "a.ts")).toEqual(["b.ts"]);
	});
});
