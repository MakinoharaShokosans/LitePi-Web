/**
 * The stylesheet splits moved rules between sibling modules, and nothing type-checks the strings
 * that name them: `vite/client` declares a CSS module as `{ [key: string]: string }`, so
 * `styles.footerEntry` is a `string` to the compiler whether or not the rule exists. A class that
 * moved one file over, or one letter of it that changed, renders as `className={undefined}` — no
 * error, no warning, just a component that quietly lost its border.
 *
 * So the two directions are checked as text: `parse` reads the class names a stylesheet defines,
 * `consumers` reads the names a file asks of the modules it imports, and the tests compare them.
 * A parser that breaks finds fewer references, which the unused-class list below reports rather
 * than passing quietly.
 */

import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, posix } from "node:path";
import { describe, expect, it } from "vitest";

const WEB = join(import.meta.dirname, "..", "..", "web", "src");

/** Every file under `web/src` whose path ends with one of `suffixes`, relative to `web/src`. */
function sourceFiles(...suffixes: string[]): string[] {
	const found: string[] = [];
	const walk = (dir: string) => {
		for (const name of readdirSync(join(WEB, dir))) {
			const path = dir === "" ? name : `${dir}/${name}`;
			if (statSync(join(WEB, path)).isDirectory()) walk(path);
			else if (suffixes.some((suffix) => path.endsWith(suffix))) found.push(path);
		}
	};
	walk("");
	return found.sort();
}

/**
 * The class names a stylesheet defines: a `.name` in any rule prelude, which is where compound
 * selectors (`.a.b`, `.a:hover`) and the rules inside `@media` put them.
 *
 * Reading preludes instead of the whole text is what keeps the dotted numbers in declarations
 * (`opacity: 0.65`) and the `w3.org` in the settings stylesheet out of the set.
 */
function parse(stylesheet: string): Set<string> {
	const names = new Set<string>();
	for (const [, prelude] of stylesheet.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]*)\{/g)) {
		// An at-rule prelude (`@media (max-width: 700px)`) declares no class of its own.
		if (prelude.trimStart().startsWith("@")) continue;
		for (const [, name] of prelude.matchAll(/\.([A-Za-z_][A-Za-z0-9_-]*)/g)) names.add(name);
	}
	return names;
}

/** One `styles.NAME` site: the class asked for, and the module the asking binding imports. */
interface Reference {
	file: string;
	module: string;
	name: string;
}

const MODULE_IMPORT = /import\s+([^;"']+?)\s+from\s+["']([^"']+\.module\.css)["']/g;

/**
 * The class names a file asks of the CSS modules it imports, each resolved to the module its own
 * binding imports — a split that moved a class to a sibling module also gives the component a
 * second import, so attributing by file would excuse exactly the mistake this looks for.
 */
function consumers(file: string): Reference[] {
	const tsx = readFileSync(join(WEB, file), "utf8");
	const references: Reference[] = [];
	for (const [, clause, specifier] of tsx.matchAll(MODULE_IMPORT)) {
		const module = posix.join(posix.dirname(file), specifier);
		const imported = clause.trim();
		// `{ a, b as c }`: the import names classes directly, so the import is the use.
		if (imported.startsWith("{")) {
			for (const named of imported.slice(1, -1).split(",")) {
				const name = named.trim().replace(/^\w+\s+as\s+/, "");
				if (name !== "") references.push({ file, module, name });
			}
			continue;
		}
		// `styles` or `* as styles`: a module object, asked with `styles.NAME` or `styles["NAME"]`.
		const binding = imported.replace(/^\*\s+as\s+/, "");
		const access = new RegExp(`\\b${binding}\\s*(?:\\.\\s*(\\w+)|\\[\\s*["']([\\w-]+)["']\\s*\\])`, "g");
		for (const [, dotted, quoted] of tsx.matchAll(access)) references.push({ file, module, name: dotted ?? quoted });
	}
	return references;
}

/** What each stylesheet defines, keyed by its path relative to `web/src`. */
const stylesheets = sourceFiles(".module.css");
const defined = new Map<string, Set<string>>(
	stylesheets.map((module) => [module, parse(readFileSync(join(WEB, module), "utf8"))]),
);

/** Every reference in the tree, in file order. */
const references = sourceFiles(".ts", ".tsx").flatMap((file) => consumers(file));

/** The `<module> <class>` keys some file does ask for. */
const asked = new Set(references.map(({ module, name }) => `${module} ${name}`));

/**
 * The rules nothing names today, and why each one may stay. The list is a ratchet: it may shrink —
 * delete an entry once a component asks for that class — and it may not grow, because a new entry
 * is a rule no class name paints, which is what this test exists to catch.
 *
 * Entries are `<module> <class>`, the same key the failure prints.
 */
const UNUSED = [
	// AnsiText paints its palette by name — `styles[tone.className]`, fed from `PALETTE` and
	// `BASIC_256` — so none of the twelve ever appears as a literal `styles.x`.
	"features/stream/entry/AnsiText.module.css black",
	"features/stream/entry/AnsiText.module.css blue",
	"features/stream/entry/AnsiText.module.css bold",
	"features/stream/entry/AnsiText.module.css brightBlack",
	"features/stream/entry/AnsiText.module.css cyan",
	"features/stream/entry/AnsiText.module.css dim",
	"features/stream/entry/AnsiText.module.css green",
	"features/stream/entry/AnsiText.module.css magenta",
	"features/stream/entry/AnsiText.module.css red",
	"features/stream/entry/AnsiText.module.css white",
	"features/stream/entry/AnsiText.module.css whiteBright",
	"features/stream/entry/AnsiText.module.css yellow",
	// Provider editor fields removed from the simplified endpoint form; selectors remain
	// grouped with active shared input rules where deleting them would split identical rules.
	"features/providers/ProviderEditor.module.css ctxField",
	"features/providers/ProviderEditor.module.css overrideRow",
	"features/providers/ProviderEditor.module.css headerRow",
	"features/providers/ProviderEditor.module.css removeModel",
	"features/providers/ProviderEditor.module.css modelMeta",
	"features/providers/ProviderEditor.module.css overrideMeta",
	"features/providers/ProviderEditor.module.css numField",
	"features/providers/ProviderEditor.module.css check",
	"features/settings/SettingsControls.module.css select",
	"features/settings/SettingsDialog.module.css saveBar",
	"features/sidebar/tree/SidebarRows.module.css wsStatus",
	"features/stream/composer/EngineeringComposer.module.css contextMenu",
	"features/stream/composer/EngineeringComposer.module.css contextItem",
	"features/stream/composer/ComposerStatusBar.module.css caption",
	"features/telemetry/TopTelemetryBar.module.css idlePill",
];

describe("a class name a component asks for", () => {
	it("is defined by the module it is asked of", () => {
		const missing = references
			.filter(({ module, name }) => defined.get(module)?.has(name) !== true)
			.map(({ file, module, name }) => `${file}: styles.${name} is not a class of ${module}`);
		expect(missing, "a moved or misspelled class renders as no class, without an error").toEqual([]);
	});
});

describe("a class name a stylesheet defines", () => {
	it("is asked for somewhere, or is one of the leftovers above", () => {
		const unused = stylesheets.flatMap((module) =>
			[...(defined.get(module) ?? [])]
				.filter((name) => !asked.has(`${module} ${name}`))
				.map((name) => `${module} ${name}`),
		);
		const added = unused.filter((entry) => !UNUSED.includes(entry));
		expect(added, `every unused class in the tree, for the list above to take or excuse:\n${unused.join("\n")}`).toEqual([]);
	});

	it("does not excuse a rule that is gone, or one something now asks for", () => {
		const stale = UNUSED.filter((entry) => {
			if (asked.has(entry)) return true;
			const [module, name] = entry.split(" ");
			return defined.get(module)?.has(name) !== true;
		});
		expect(stale, "an excuse that outlived its rule hides the next real leftover").toEqual([]);
	});
});
