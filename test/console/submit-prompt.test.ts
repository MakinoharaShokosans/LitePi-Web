/**
 * What Enter decides, away from the JSX.
 *
 * Three answers and one recovery: there is nothing to say so the run is aborted, the text is a
 * local command so pi never sees it, the text is a prompt so it is sent — and if the bridge
 * refuses that prompt, the draft and its attachments come back. The recovery is the part worth
 * pinning: a bridge refusal is not in the transcript, because the bridge reads the inlined
 * files, so a prompt that vanished from the field without going off would be a lost task.
 */

import { describe, expect, it, vi } from "vitest";
import type { PromptOptions } from "../../web/src/api/client.ts";
import type { ImageAttachment } from "../../web/src/api/types.ts";
import { submitPrompt } from "../../web/src/features/stream/composer/submit-prompt.ts";
import type { AttachmentDraft } from "../../web/src/features/stream/composer/use-attachments.ts";

function image(name: string): ImageAttachment {
	return { data: "AAAA", mimeType: "image/png", name };
}

function draft(overrides: Partial<AttachmentDraft> = {}): AttachmentDraft {
	const images = overrides.images ?? [];
	const files = overrides.files ?? [];
	return {
		images,
		files,
		notice: null,
		hasPayload: images.length > 0 || files.length > 0,
		addImages: async () => undefined,
		addFile: () => undefined,
		removeImage: () => undefined,
		removeFile: () => undefined,
		say: vi.fn(),
		clear: vi.fn(),
		restore: vi.fn(),
		...overrides,
	};
}

/** Lets the promise a refused send returns settle. */
async function flush(): Promise<void> {
	for (let round = 0; round < 4; round += 1) await Promise.resolve();
}

function options(overrides: Partial<Parameters<typeof submitPrompt>[0]> = {}) {
	return {
		draft: "",
		running: false,
		queueMode: "followUp" as const,
		attachments: draft(),
		sendPrompt: vi.fn<(text: string, options?: PromptOptions) => Promise<void>>().mockResolvedValue(undefined),
		setDraft: vi.fn(),
		abortRun: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
		runCommand: vi.fn<(name: string) => boolean>().mockReturnValue(false),
		...overrides,
	};
}

describe("an empty prompt", () => {
	it("stops the run that is going instead of sending nothing", () => {
		const setup = options({ draft: "   ", running: true });

		submitPrompt(setup);

		expect(setup.abortRun).toHaveBeenCalledTimes(1);
		expect(setup.sendPrompt).not.toHaveBeenCalled();
	});

	it("does nothing at all when no run is going", () => {
		const setup = options({ draft: "   " });

		submitPrompt(setup);

		expect(setup.abortRun).not.toHaveBeenCalled();
		expect(setup.sendPrompt).not.toHaveBeenCalled();
	});

	it("sends when there is no text but there is an image", () => {
		const setup = options({ attachments: draft({ images: [image("a.png")] }) });

		submitPrompt(setup);

		expect(setup.abortRun).not.toHaveBeenCalled();
		expect(setup.sendPrompt).toHaveBeenCalledWith("", { images: [image("a.png")], files: [] });
	});
});

describe("a local slash command", () => {
	it("is answered by the console, so pi never sees it", () => {
		const setup = options({ draft: "/new", runCommand: vi.fn().mockReturnValue(true) });

		submitPrompt(setup);

		expect(setup.runCommand).toHaveBeenCalledWith("new");
		expect(setup.sendPrompt).not.toHaveBeenCalled();
		expect(setup.attachments.clear).not.toHaveBeenCalled();
	});

	it("leaves a slash command pi owns as a prompt, trimming the name out of the text", () => {
		const setup = options({ draft: "/model gpt", runCommand: vi.fn().mockReturnValue(false) });

		submitPrompt(setup);

		expect(setup.runCommand).toHaveBeenCalledWith("model");
		expect(setup.sendPrompt).toHaveBeenCalledWith("/model gpt", { images: [], files: [] });
	});
});

describe("a prompt on its way", () => {
	it("carries the images and the files, and empties the rows behind it", () => {
		const attachments = draft({ images: [image("a.png")], files: ["src/main.ts"] });
		const setup = options({ draft: "  读一下  ", attachments });

		submitPrompt(setup);

		expect(setup.sendPrompt).toHaveBeenCalledWith("读一下", { images: attachments.images, files: ["src/main.ts"] });
		expect(attachments.clear).toHaveBeenCalledTimes(1);
		expect(attachments.say).toHaveBeenCalledWith(null);
	});

	it("names the queue mode only while a turn is running", () => {
		const idleSend = vi.fn<(text: string, options?: PromptOptions) => Promise<void>>().mockResolvedValue(undefined);
		submitPrompt(options({ draft: "下一个", sendPrompt: idleSend }));
		expect(idleSend.mock.calls[0]?.[1]).not.toHaveProperty("behavior");

		const busySend = vi.fn<(text: string, options?: PromptOptions) => Promise<void>>().mockResolvedValue(undefined);
		submitPrompt(options({ draft: "插一句", running: true, queueMode: "steer", sendPrompt: busySend }));
		expect(busySend.mock.calls[0]?.[1]).toMatchObject({ behavior: "steer" });
	});
});

describe("a prompt the bridge refuses", () => {
	it("puts the text and the attachments back, and says why", async () => {
		const attachments = draft({ images: [image("a.png")], files: ["src/very-large.log"] });
		const setup = options({
			draft: "看看这个",
			attachments,
			sendPrompt: vi.fn().mockRejectedValue(new Error("at most 8 files per prompt")),
		});

		submitPrompt(setup);
		await flush();

		expect(attachments.say).toHaveBeenLastCalledWith("at most 8 files per prompt");
		expect(setup.setDraft).toHaveBeenCalledWith("看看这个");
		expect(attachments.restore).toHaveBeenCalledWith([image("a.png")], ["src/very-large.log"]);
	});
});
