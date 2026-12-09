/**
 * @vitest-environment jsdom
 *
 * Model output rendered into the DOM: what DOMPurify has to remove, and the two things
 * the renderer adds on top of it (remote images held back, outbound links hardened).
 */

import { describe, expect, it } from "vitest";
import { markdownToSafeHtml } from "../../web/src/features/stream/entry/Markdown.tsx";

/** What the browser would insert. */
function render(markdown: string, selector: string): Element | null {
	const host = document.createElement("div");
	host.innerHTML = markdownToSafeHtml(markdown);
	return host.querySelector(selector);
}

function all(markdown: string, selector: string): Element[] {
	const host = document.createElement("div");
	host.innerHTML = markdownToSafeHtml(markdown);
	return [...host.querySelectorAll(selector)];
}

describe("active content", () => {
	it("removes a script element and keeps the prose", () => {
		const html = markdownToSafeHtml("before\n\n<script>alert(1)</script>\n\nafter");
		expect(html).not.toContain("<script");
		expect(html).not.toContain("alert(1)");
		expect(html).toContain("before");
		expect(html).toContain("after");
	});

	it("removes inline event handlers", () => {
		const html = markdownToSafeHtml('<img src="x.png" onerror="alert(1)"><div onclick="alert(2)">click</div>');
		expect(html).not.toMatch(/onerror|onclick/i);
	});

	it("drops form controls, which markdown cannot produce", () => {
		const html = markdownToSafeHtml('<form action="/steal"><input name="k"><button>go</button></form>');
		expect(html).not.toContain("<form");
		expect(html).not.toContain("<button");
		expect(html).not.toContain('name="k"');
	});

	it("drops a style block and a style attribute", () => {
		const html = markdownToSafeHtml('<style>body{display:none}</style><p style="position:fixed">x</p>');
		expect(html).not.toContain("<style");
		expect(html).not.toContain("position:fixed");
	});

	it("drops an iframe and an object", () => {
		const html = markdownToSafeHtml('<iframe src="https://evil.test"></iframe><object data="x.swf"></object>');
		expect(html).not.toMatch(/<(iframe|object)/i);
	});

	it("keeps no data: URL on an image either, which could be an inline document", () => {
		// DOMPurify allows data: for images by default; ADD_DATA_URI_TAGS turns that off.
		expect(markdownToSafeHtml("![x](data:text/html;base64,PHNjcmlwdD4=)")).not.toMatch(/data:/i);
	});
});

describe("remote images", () => {
	it("replaces an http image with a placeholder that names where it points", () => {
		const placeholder = render("![a chart](https://tracker.example/pixel.png?u=1)", "[data-remote-image]");
		expect(placeholder).not.toBeNull();
		expect(placeholder?.textContent).toContain("a chart");
		expect(placeholder?.textContent).toContain("tracker.example");
		expect(placeholder?.querySelector("img")).toBeNull();
	});

	it("loads nothing from the sender's host", () => {
		const host = document.createElement("div");
		host.innerHTML = markdownToSafeHtml("![x](https://tracker.example/pixel.png)");
		expect(host.querySelector("img")).toBeNull();
		expect([...host.querySelectorAll("*")].some((element) => element.getAttribute("src") !== null)).toBe(false);
	});

	it("lets the reader open the image deliberately", () => {
		const link = render("![x](https://tracker.example/pixel.png)", "[data-remote-image] a");
		expect(link?.getAttribute("href")).toBe("https://tracker.example/pixel.png");
		expect(link?.getAttribute("rel")).toBe("noreferrer noopener");
		expect(link?.getAttribute("target")).toBe("_blank");
	});

	it("keeps a relative image, which comes from the console itself", () => {
		expect(render("![x](/api/file?path=shot.png)", "img")?.getAttribute("src")).toBe("/api/file?path=shot.png");
	});

	it("replaces every remote image in a block of them", () => {
		const html = markdownToSafeHtml("![a](https://a.test/1.png) ![b](http://b.test/2.png)");
		expect(all(html, "[data-remote-image]")).toHaveLength(2);
	});
});

describe("outbound links", () => {
	it("opens an http link in its own tab without a handle back", () => {
		const link = render("[docs](https://example.test/docs)", "a");
		expect(link?.getAttribute("target")).toBe("_blank");
		expect(link?.getAttribute("rel")).toBe("noreferrer noopener");
	});

	it("leaves an in-page or relative link alone", () => {
		expect(render("[top](#top)", "a")?.getAttribute("target")).toBeNull();
		expect(render("[file](/api/file?path=a.ts)", "a")?.getAttribute("target")).toBeNull();
	});
});

describe("markdown still renders", () => {
	it("keeps a gfm table", () => {
		expect(render("| a | b |\n| - | - |\n| 1 | 2 |", "table td")?.textContent).toBe("1");
	});

	it("keeps a fenced code block with its language class", () => {
		expect(render("```ts\nconst a = 1;\n```", "pre code")?.getAttribute("class")).toContain("language-ts");
	});

	it("keeps inline code, emphasis and headings", () => {
		expect(render("`a.ts` *em* **strong**", "code")?.textContent).toBe("a.ts");
		expect(render("**strong**", "strong")?.textContent).toBe("strong");
		expect(render("## Heading", "h2")?.textContent).toBe("Heading");
	});

	it("keeps a task list as an inert checkbox", () => {
		const box = render("- [x] done", "input");
		expect(box?.getAttribute("type")).toBe("checkbox");
		expect(box?.hasAttribute("disabled")).toBe(true);
		expect(box?.hasAttribute("checked")).toBe(true);
	});

	it("removes any other input the model writes", () => {
		// An input with a src loads it, and one named attribute could be submitted.
		const html = markdownToSafeHtml('<input type="image" src="https://tracker.example/p.gif"><input type="text">');
		expect(html).not.toContain("tracker.example");
		expect(html).not.toContain("type=\"text\"");
	});
});
