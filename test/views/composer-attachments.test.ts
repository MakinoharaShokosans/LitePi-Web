/* @vitest-environment jsdom */

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it } from "vitest";
import { ComposerAttachments } from "../../web/src/features/stream/composer/ComposerAttachments.tsx";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it("opens a pasted image preview from the composer attachment strip", () => {
	const host = document.createElement("div");
	const root = createRoot(host);
	act(() => root.render(createElement(ComposerAttachments, {
		files: [],
		images: [{ name: "pasted.png", mimeType: "image/png", data: "aGVsbG8=" }],
		onRemoveFile: () => undefined,
		onRemoveImage: () => undefined,
	})));

	const preview = host.querySelector<HTMLButtonElement>('button[aria-label="查看 pasted.png"]');
	expect(preview).not.toBeNull();
	act(() => preview?.click());
	expect(document.querySelector('[role="dialog"] img[alt="pasted.png"]')).not.toBeNull();
	act(() => root.unmount());
});
