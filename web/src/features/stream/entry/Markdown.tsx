/**
 * Markdown view for assistant text. Model output is untrusted input rendered into the
 * DOM, so DOMPurify sanitizes the generated HTML before it is inserted.
 *
 * Two things keep a streaming turn cheap: while text is still arriving the parse is
 * throttled to ~16 fps instead of every token, and finished blocks are memoized so a new
 * delta at the bottom never re-renders the history above it.
 */

import DOMPurify from "dompurify";
import { marked } from "marked";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import styles from "./Markdown.module.css";

marked.setOptions({ breaks: true, gfm: true });

/**
 * `html` profile: no SVG or MathML surface, and no form, style or embedded-document tags,
 * which markdown cannot legitimately produce and an injection needs.
 *
 * The URI rule narrows what may sit in `src`/`href` to a scheme the console means to
 * support or a relative path. It does not cover `data:` on an image, which DOMPurify
 * allows by design and `markdownToSafeHtml` deals with.
 */
const PURIFY_CONFIG = {
	USE_PROFILES: { html: true },
	FORBID_TAGS: ["style", "form", "button", "textarea", "select", "link", "meta", "iframe", "object", "embed"],
	FORBID_ATTR: ["style"],
	ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto|tel):|[^a-z]|[a-z+.-]+(?:[^a-z+.-:]|$))/i,
};

/** A file path in prose, optionally with `:line`, inside a code span. */
const PATH_CODES = /^[\w./@-]+\.(?:tsx?|jsx?|mjs|cjs|json|md|css|scss|html|py|go|rs|java|rb|php|sh|ya?ml|toml|sql|txt)(?::\d+)?$/;

const REMOTE_URL = /^https?:\/\//i;

/**
 * Where a remote image points, as a label and a link instead of a request.
 *
 * A remote image is the one thing markdown can make the browser fetch without a click,
 * which tells whoever sent the URL that the console is open, so the reader decides.
 */
function remoteImagePlaceholder(image: Element, src: string): Element {
	const host = URL.parse(src)?.host ?? src;
	const placeholder = document.createElement("span");
	placeholder.setAttribute("data-remote-image", "");
	const alt = image.getAttribute("alt")?.trim() ?? "";
	placeholder.append(`${alt === "" ? "" : `${alt} · `}未加载远程图片 ${host}`);

	const open = document.createElement("a");
	open.href = src;
	open.textContent = "打开";
	open.rel = "noreferrer noopener";
	open.target = "_blank";
	placeholder.append(open);
	return placeholder;
}

/** Makes a link that leaves the console open in its own tab, and unable to reach back. */
function hardenOutboundLink(anchor: Element): void {
	if (!REMOTE_URL.test(anchor.getAttribute("href") ?? "")) return;
	anchor.setAttribute("target", "_blank");
	anchor.setAttribute("rel", "noreferrer noopener");
}

/**
 * A task list is a GFM feature worth keeping, but an `input` is a form control, so the only
 * one that survives is a checkbox rebuilt from constants: disabled, unnamed, nothing to
 * submit and no `src` to load.
 */
function inertCheckbox(input: Element): Element {
	const box = document.createElement("input");
	box.type = "checkbox";
	box.disabled = true;
	box.checked = input.hasAttribute("checked");
	if (box.checked) box.setAttribute("checked", "");
	return box;
}

/**
 * Markdown to HTML that is safe to insert: DOMPurify removes active content, and a second
 * pass over its own output normalizes the few things it leaves (task-list boxes, remote
 * images, outbound links). The pass only builds elements from constants and copied text,
 * so it cannot reintroduce what was just removed.
 */
export function markdownToSafeHtml(text: string): string {
	const template = document.createElement("template");
	template.innerHTML = DOMPurify.sanitize(marked.parse(text, { async: false }), PURIFY_CONFIG);

	for (const image of template.content.querySelectorAll("img")) {
		const src = image.getAttribute("src") ?? "";
		// A `data:` image is an inline document; markdown has no use for one here.
		if (REMOTE_URL.test(src)) image.replaceWith(remoteImagePlaceholder(image, src));
		else if (src.startsWith("data:")) image.removeAttribute("src");
	}
	for (const anchor of template.content.querySelectorAll("a")) hardenOutboundLink(anchor);
	for (const input of template.content.querySelectorAll("input")) {
		if (input.getAttribute("type") === "checkbox") input.replaceWith(inertCheckbox(input));
		else input.remove();
	}

	return template.innerHTML;
}

/**
 * Re-parses at most every `intervalMs` while `streaming`, and immediately once it stops.
 * Without this, a 4 000-token answer re-parses the whole message thousands of times.
 */
function usePacedText(text: string, streaming: boolean, intervalMs = 60): string {
	const latest = useRef(text);
	latest.current = text;
	const [paced, setPaced] = useState(text);

	useEffect(() => {
		if (!streaming) {
			setPaced(latest.current);
			return;
		}
		const timer = window.setInterval(() => {
			setPaced((previous) => (previous === latest.current ? previous : latest.current));
		}, intervalMs);
		return () => window.clearInterval(timer);
	}, [streaming, intervalMs]);

	return streaming ? paced : text;
}

export interface MarkdownProps {
	text: string;
	/** True while the message is still growing, which enables the throttled parse. */
	streaming?: boolean;
}

export const Markdown = memo(function Markdown({ text, streaming = false }: MarkdownProps) {
	const paced = usePacedText(text, streaming);
	const html = useMemo(() => markdownToSafeHtml(paced), [paced]);

	// A path in a code span is a pointer to a file: clicking it copies the path.
	const onClick = (event: React.MouseEvent<HTMLDivElement>) => {
		const code = (event.target as HTMLElement).closest("code");
		if (!(code instanceof HTMLElement)) return;
		const value = code.textContent?.trim() ?? "";
		if (!PATH_CODES.test(value)) return;
		void navigator.clipboard?.writeText(value).then(() => {
			code.dataset.copied = "true";
			window.setTimeout(() => delete code.dataset.copied, 1000);
		});
	};

	return (
		// biome-ignore lint/security/noDangerouslySetInnerHtml: sanitized by DOMPurify above
		<div className={styles.markdown} onClick={onClick} dangerouslySetInnerHTML={{ __html: html }} />
	);
});
