/**
 * Does the suite actually catch a broken line?
 *
 * A test that exists proves nothing: the file can pass while the behaviour is wrong, because
 * the assertion was phrased with the same constant the code uses, or the module was never
 * imported at all. This script answers the only question that matters — if I break this line,
 * does something turn red? — by breaking it, running the tests, and putting it back.
 *
 * Each probe names one exact string in one source file and the test files that must notice.
 * A probe that runs green is a hole, and the exit code says so.
 *
 * Only a red test run counts as caught: a renamed test file, a missing `npx`, or a vitest that
 * died before collecting anything also exits non-zero, and scoring those as kills is how a
 * probe table rots while still printing 100%.
 *
 *   node scripts/mutation-probe.mjs            every probe
 *   node scripts/mutation-probe.mjs turn       probes whose name matches "turn"
 *   node scripts/mutation-probe.mjs --list     what would run
 *
 * A probe that its own test files let through re-runs the whole suite before it is believed: a
 * `tests` list that names the wrong file is a MISFILED probe, not a hole, and saying so is what
 * keeps this table honest about what it has actually verified.
 *
 * It edits source files, so it refuses to start on a dirty tree, re-reads the file before
 * writing, and restores the original bytes in a `finally`: a crash must not leave a mutation
 * behind. It is deliberately not part of `npm run check` — this is an audit you ask for, not
 * a gate that runs on every commit.
 */

import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

/** Every probe: the line to break, and the tests that are supposed to notice. */
const PROBES = [
	{
		name: "the cluster keeps every step instead of the newest five",
		file: "web/src/features/stream/rows.ts",
		find: "\t\t\thidden: run.length - CLUSTER_KEEP,",
		replace: "\t\t\thidden: 0,",
		tests: ["test/step-cluster.test.ts"],
	},
	{
		name: "every rail tab is in the tab order",
		file: "web/src/features/settings/SettingsDialog.tsx",
		find: "\t\t\t\t\t\t\ttabIndex={section === entry.id ? 0 : -1}",
		replace: "\t\t\t\t\t\t\ttabIndex={0}",
		tests: ["test/settings-dialog.test.ts"],
	},
	{
		name: "the arrows move the selection but leave focus behind",
		file: "web/src/features/settings/SettingsDialog.tsx",
		find: "\t\ttarget?.focus();",
		replace: "\t\tvoid target;",
		tests: ["test/settings-dialog.test.ts"],
	},
	{
		name: "reopening the dialog lands on the subject last read",
		file: "web/src/features/settings/SettingsDialog.tsx",
		find: "\t\tif (state.settingsOpen) setSection(\"session\");",
		replace: "\t\tif (false) setSection(\"session\");",
		tests: ["test/settings-dialog.test.ts"],
	},
	{
		name: "the pane is not keyed on its subject, so a draft leaks into the next one",
		file: "web/src/features/settings/SettingsDialog.tsx",
		find: "\t\t\t\t\tkey={section}",
		replace: "\t\t\t\t\tkey=\"pane\"",
		tests: ["test/settings-dialog.test.ts"],
	},
	{
		name: "the diff calls a hunk marker a context line",
		file: "web/src/features/stream/DiffModal.tsx",
		find: "\tif (line.startsWith(\"@@\")) return \"hunk\";",
		replace: "\tif (line.startsWith(\"@@\")) return \"context\";",
		tests: ["test/diff-modal.test.ts"],
	},
	{
		name: "the diff calls an added line a deletion",
		file: "web/src/features/stream/DiffModal.tsx",
		find: "\tif (line.startsWith(\"+\")) return \"add\";",
		replace: "\tif (line.startsWith(\"+\")) return \"del\";",
		tests: ["test/diff-modal.test.ts"],
	},
	{
		name: "the diff's own +++ header is drawn as an added line",
		file: "web/src/features/stream/DiffModal.tsx",
		find: "\tif (line.startsWith(\"+++\") || line.startsWith(\"---\")) return \"meta\";\n",
		replace: "",
		tests: ["test/diff-modal.test.ts"],
	},
	{
		name: "a second file is painted over the first one's lines",
		file: "web/src/features/stream/DiffModal.tsx",
		find: "\t\tsetPayload(null);\n",
		replace: "",
		tests: ["test/diff-modal.test.ts"],
	},
	{
		name: "an answer that lands after the dialog closed is still painted",
		file: "web/src/features/stream/DiffModal.tsx",
		find: "\t\t\t\tif (!cancelled) setPayload(next);",
		replace: "\t\t\t\tsetPayload(next);",
		tests: ["test/diff-modal.test.ts"],
	},
	{
		name: "a failed read is painted as a diff that arrived",
		file: "web/src/features/stream/DiffModal.tsx",
		find: "\t\t\t\tif (!cancelled) setError(messageOf(cause));",
		replace: "\t\t\t\tif (!cancelled) setPayload(DIFF_PLACEHOLDER);",
		tests: ["test/diff-modal.test.ts"],
	},
	{
		name: "an empty diff line collapses the line it belongs to",
		file: "web/src/features/stream/DiffModal.tsx",
		find: "{line.length === 0 ? \" \" : line}",
		replace: "{line}",
		tests: ["test/diff-modal.test.ts"],
	},
	{
		name: "the footnote says a snapshot diff is a git one",
		file: "web/src/features/stream/DiffModal.tsx",
		find: "payload.git ? \"来自 git 工作区：还原等于 git checkout\" : \"来自回合开始时的快照\"",
		replace: "\"来自 git 工作区：还原等于 git checkout\"",
		tests: ["test/diff-modal.test.ts"],
	},
	{
		name: "the diff dialog is drawn even with no file open",
		file: "web/src/features/stream/DiffModal.tsx",
		find: "\t\t\topen={path !== null}",
		replace: "\t\t\topen={true}",
		tests: ["test/diff-modal.test.ts"],
	},
	{
		name: "a file that cannot be reverted is not marked",
		file: "web/src/features/stream/DiffModal.tsx",
		find: "{file.revertable ? null : <span className={styles.locked}>无法还原</span>}",
		replace: "{null}",
		tests: ["test/diff-modal.test.ts"],
	},
	{
		name: "a bridge that found no change draws an empty body instead of saying so",
		file: "web/src/features/stream/DiffModal.tsx",
		find: "\t\t\t\t{payload === null || payload.files.length > 0 ? null : (",
		replace: "\t\t\t\t{payload === null ? null : (",
		tests: ["test/diff-modal.test.ts"],
	},
	{
		name: "the row menu opens without putting focus in it",
		file: "web/src/features/sidebar/SidebarMenus.tsx",
		find: "\t\tmenuRef.current?.querySelector<HTMLElement>(\"[role='menuitem']:not(:disabled)\")?.focus();",
		replace: "\t\tvoid menuRef.current;",
		tests: ["test/sidebar-menus.test.ts"],
	},
	{
		name: "closing the row menu drops focus on the floor",
		file: "web/src/features/sidebar/SidebarMenus.tsx",
		find: "\t\t\tif (opener?.isConnected === true) opener.focus();",
		replace: "\t\t\tvoid opener;",
		tests: ["test/sidebar-menus.test.ts"],
	},
	{
		name: "ArrowUp on the first row menu item is a dead key",
		file: "web/src/features/sidebar/SidebarMenus.tsx",
		find: ": (current + step + items.length) % items.length;",
		replace: ": (current + step) % items.length;",
		tests: ["test/sidebar-menus.test.ts"],
	},
	{
		name: "the row menu walks into its disabled item",
		file: "web/src/features/sidebar/SidebarMenus.tsx",
		find: "querySelectorAll<HTMLElement>(\"[role='menuitem']:not(:disabled)\") ?? [])]",
		replace: "querySelectorAll<HTMLElement>(\"[role='menuitem']\") ?? [])]",
		tests: ["test/sidebar-menus.test.ts"],
	},
	{
		name: "Escape closes the row menu and still arms the console's abort",
		file: "web/src/features/sidebar/SidebarMenus.tsx",
		find: "\t\t\t// An open menu closes first; the console's Esc-to-abort checks for this.\n\t\t\tevent.preventDefault();",
		replace: "\t\t\t// An open menu closes first; the console's Esc-to-abort checks for this.",
		tests: ["test/sidebar-menus.test.ts"],
	},
	{
		name: "a press inside the row menu closes it",
		file: "web/src/features/sidebar/SidebarMenus.tsx",
		find: "if (target && (menuRef.current?.contains(target) || target.closest(\"[data-more-btn='true']\"))) {",
		replace: "if (target && target.closest(\"[data-more-btn='true']\")) {",
		tests: ["test/sidebar-menus.test.ts"],
	},
	{
		name: "a press on the button that opened the row menu closes it",
		file: "web/src/features/sidebar/SidebarMenus.tsx",
		find: "if (target && (menuRef.current?.contains(target) || target.closest(\"[data-more-btn='true']\"))) {",
		replace: "if (target && menuRef.current?.contains(target)) {",
		tests: ["test/sidebar-menus.test.ts"],
	},
	{
		name: "a project with no process still offers to close one",
		file: "web/src/features/sidebar/SidebarMenus.tsx",
		find: "disabled={!workspaces.some((workspace) => workspace.cwd === menu.cwd && workspace.running)}",
		replace: "disabled={false}",
		tests: ["test/sidebar-menus.test.ts"],
	},
	{
		name: "the stop dialog is told the project has no live sessions",
		file: "web/src/features/sidebar/SidebarMenus.tsx",
		find: "live: workspace?.sessions.length ?? 0,",
		replace: "live: 0,",
		tests: ["test/sidebar-menus.test.ts"],
	},
	{
		name: "a session with no process still offers to stop it",
		file: "web/src/features/sidebar/SidebarMenus.tsx",
		find: "{liveSessions.has(menu.path) ? (",
		replace: "{true ? (",
		tests: ["test/sidebar-menus.test.ts"],
	},
	{
		name: "the row menu copies the project name instead of its path",
		file: "web/src/features/sidebar/SidebarMenus.tsx",
		find: "void navigator.clipboard?.writeText(menu.cwd).catch(() => {});",
		replace: "void navigator.clipboard?.writeText(menu.name).catch(() => {});",
		tests: ["test/sidebar-menus.test.ts"],
	},
	{
		name: "the row menu stays open after an item was pressed",
		file: "web/src/features/sidebar/SidebarMenus.tsx",
		find: "\t\t\t\t\t\t\tonStartSession(menu.cwd);\n\t\t\t\t\t\t\tonClose();",
		replace: "\t\t\t\t\t\t\tonStartSession(menu.cwd);",
		tests: ["test/sidebar-menus.test.ts"],
	},
	{
		name: "the combobox filters on the label only, so a provider cannot be found by its id",
		file: "web/src/primitives/Combobox.tsx",
		find: "\treturn option.label.toLowerCase().includes(needle) || option.value.toLowerCase().includes(needle);",
		replace: "\treturn option.label.toLowerCase().includes(needle);",
		tests: ["test/combobox.test.ts"],
	},
	{
		name: "the combobox list ignores the row cap it was given",
		file: "web/src/primitives/Combobox.tsx",
		find: "options.filter((option) => matches(option, text)).slice(0, maxRows)",
		replace: "options.filter((option) => matches(option, text))",
		tests: ["test/combobox.test.ts"],
	},
	{
		name: "Enter on a closed combobox opens it instead of doing nothing",
		file: "web/src/primitives/Combobox.tsx",
		find: "\t\tif (event.key === \"Enter\") {\n\t\t\tif (!open) return;",
		replace: "\t\tif (event.key === \"Enter\") {\n\t\t\tif (!open) setOpen(true);",
		tests: ["test/combobox.test.ts"],
	},
	{
		name: "Escape leaves the typed search in the field",
		file: "web/src/primitives/Combobox.tsx",
		find: "\t\tif (event.key === \"Escape\" && open) {\n\t\t\tevent.preventDefault();\n\t\t\tclose();",
		replace: "\t\tif (event.key === \"Escape\" && open) {\n\t\t\tevent.preventDefault();\n\t\t\tsetOpen(false);",
		tests: ["test/combobox.test.ts"],
	},
	{
		name: "a mousedown on an option commits it",
		file: "web/src/primitives/Combobox.tsx",
		find: "\t\t\t\t\t\t\tonMouseDown={(event) => event.preventDefault()}\n\t\t\t\t\t\t\tonClick={() => pick(index)}",
		replace: "\t\t\t\t\t\t\tonMouseDown={() => pick(index)}\n\t\t\t\t\t\t\tonClick={() => pick(index)}",
		tests: ["test/combobox.test.ts"],
	},
	{
		name: "the combobox stays open when the pointer goes down elsewhere",
		file: "web/src/primitives/Combobox.tsx",
		find: "\t\t\tif (rootRef.current !== null && !rootRef.current.contains(event.target as Node)) close();",
		replace: "\t\t\tvoid event;",
		tests: ["test/combobox.test.ts"],
	},
	{
		name: "a free-form row is offered for a value that is already an option",
		file: "web/src/primitives/Combobox.tsx",
		find: "\t\tallowCustom && text.trim().length > 0 && !options.some((option) => option.value === text.trim());",
		replace: "\t\tallowCustom && text.trim().length > 0;",
		tests: ["test/combobox.test.ts"],
	},
	{
		name: "the committed option is not marked as selected",
		file: "web/src/primitives/Combobox.tsx",
		find: "\t\t\t\t\t\t\taria-selected={option.value === value}",
		replace: "\t\t\t\t\t\t\taria-selected={false}",
		tests: ["test/combobox.test.ts"],
	},
	{
		name: "the drawer drops its content the instant it closes",
		file: "web/src/features/inspector/InspectorDrawer.tsx",
		find: "\t\tconst timer = window.setTimeout(() => setContent(false), EXIT_MS);",
		replace: "\t\tsetContent(false);",
		tests: ["test/inspector-drawer.test.ts"],
	},
	{
		name: "the drawer keeps drawing the panel that was open before",
		file: "web/src/features/inspector/InspectorDrawer.tsx",
		find: "\tif (panel !== null && shown !== panel) setShown(panel);",
		replace: "\tvoid panel;",
		tests: ["test/inspector-drawer.test.ts"],
	},
	{
		name: "a closed drawer still takes the keyboard",
		file: "web/src/features/inspector/InspectorDrawer.tsx",
		find: "\t\t\t\tinert={!open}",
		replace: "\t\t\t\tinert={false}",
		tests: ["test/inspector-drawer.test.ts"],
	},
	{
		name: "a closed drawer is still read aloud",
		file: "web/src/features/inspector/InspectorDrawer.tsx",
		find: "\t\t\t\taria-hidden={!open}\n\t\t\t\tinert={!open}",
		replace: "\t\t\t\taria-hidden={false}\n\t\t\t\tinert={!open}",
		tests: ["test/inspector-drawer.test.ts"],
	},
	{
		name: "the drawer names the panel it was showing before",
		file: "web/src/features/inspector/InspectorDrawer.tsx",
		find: "\t\t\t\taria-label={meta.title}",
		replace: "\t\t\t\taria-label=\"会话检视\"",
		tests: ["test/inspector-drawer.test.ts"],
	},
	{
		name: "an extension's blank line is drawn as nothing at all",
		file: "web/src/features/inspector/ExtensionPanel.tsx",
		find: "{line === \"\" ? \"\\u00a0\" : line}",
		replace: "{line}",
		tests: ["test/inspector-drawer.test.ts"],
	},
	{
		name: "the session pane draws its switches with no session at all",
		file: "web/src/features/settings/SessionTab.tsx",
		find: "\tif (session === null) {",
		replace: "\tif (false) {",
		tests: ["test/session-tab.test.ts"],
	},
	{
		name: "the compaction switch shows the opposite of what the session reports",
		file: "web/src/features/settings/SessionTab.tsx",
		find: "\t\t\t\t\tchecked={session.autoCompactionEnabled}",
		replace: "\t\t\t\t\tchecked={!session.autoCompactionEnabled}",
		tests: ["test/session-tab.test.ts"],
	},
	{
		name: "the steering row writes the follow-up switch",
		file: "web/src/features/settings/SessionTab.tsx",
		find: "\t\t\t\t\tonChange={(next) => void setSteeringMode(next)}",
		replace: "\t\t\t\t\tonChange={(next) => void setFollowUpMode(next)}",
		tests: ["test/session-tab.test.ts"],
	},
	{
		name: "the follow-up row shows the steering mode",
		file: "web/src/features/settings/SessionTab.tsx",
		find: "\t\t\t\t\tvalue={session.followUpMode}",
		replace: "\t\t\t\t\tvalue={session.steeringMode}",
		tests: ["test/session-tab.test.ts"],
	},
	{
		name: "the compaction switch sends the opposite of what it was asked",
		file: "web/src/features/settings/SessionTab.tsx",
		find: "\t\t\t\t\tonChange={(next) => void setAutoCompaction(next)}",
		replace: "\t\t\t\t\tonChange={(next) => void setAutoCompaction(!next)}",
		tests: ["test/session-tab.test.ts"],
	},
	{
		name: "an unauthenticated browser is told it is logged in",
		file: "web/src/features/settings/AccountSection.tsx",
		find: "\t\t\t\t\tlabel={required ? (authenticated ? \"这个浏览器已登录\" : \"这个浏览器未登录\") : \"任何人都能打开这个地址\"}",
		replace: "\t\t\t\t\tlabel={required ? \"这个浏览器已登录\" : \"任何人都能打开这个地址\"}",
		tests: ["test/account-section.test.ts"],
	},
	{
		name: "a bridge with no password is drawn as trusted",
		file: "web/src/features/settings/AccountSection.tsx",
		find: "<Badge state={required ? \"trusted\" : \"caution\"}>",
		replace: "<Badge state={\"trusted\"}>",
		tests: ["test/account-section.test.ts"],
	},
	{
		name: "the way out is offered to a browser with no session",
		file: "web/src/features/settings/AccountSection.tsx",
		find: "\t\t\t\t\t\t{required && authenticated ? (",
		replace: "\t\t\t\t\t\t{required ? (",
		tests: ["test/account-section.test.ts"],
	},
	{
		name: "picking the theme already in use flips it anyway",
		file: "web/src/features/settings/AppearanceSection.tsx",
		find: "\t\t\t\t\t\t\t\tif ((item.value === \"dark\") !== dark) toggleTheme();",
		replace: "\t\t\t\t\t\t\t\ttoggleTheme();",
		tests: ["test/appearance-section.test.ts"],
	},
	{
		name: "both theme cards are drawn as pressed",
		file: "web/src/features/settings/AppearanceSection.tsx",
		find: "\t\t\t\t\t\t\t\taria-pressed={active}",
		replace: "\t\t\t\t\t\t\t\taria-pressed={true}",
		tests: ["test/appearance-section.test.ts"],
	},
	{
		name: "the pane never asks the system about reduced motion",
		file: "web/src/features/settings/AppearanceSection.tsx",
		find: "\t\tsetReduced(list.matches);",
		replace: "\t\tsetReduced(false);",
		tests: ["test/appearance-section.test.ts"],
	},
	{
		name: "a system preference that changes while the pane is open is ignored",
		file: "web/src/features/settings/AppearanceSection.tsx",
		find: "\t\tlist.addEventListener(\"change\", onChange);",
		replace: "\t\tvoid onChange;",
		tests: ["test/appearance-section.test.ts"],
	},
	{
		name: "the defaults section rewrites a leaf that did not change",
		file: "web/src/features/settings/EndpointsSection.tsx",
		find: "\t\tif (draft.provider !== saved.provider) patch[DEFAULTS.provider] = draft.provider;",
		replace: "\t\tpatch[DEFAULTS.provider] = draft.provider;",
		tests: ["test/endpoints-section.test.ts"],
	},
	{
		name: "changing the provider keeps a model from the old one",
		file: "web/src/features/settings/EndpointsSection.tsx",
		find: "\t\t\t\t\t\t\t\tsetDraft((current) => ({ ...current, provider: event.target.value, model: \"\" }));",
		replace: "\t\t\t\t\t\t\t\tsetDraft((current) => ({ ...current, provider: event.target.value }));",
		tests: ["test/endpoints-section.test.ts"],
	},
	{
		name: "a stored value the bridge does not offer is dropped from the select",
		file: "web/src/features/settings/EndpointsSection.tsx",
		find: "\tif (value === \"\" || known) return null;",
		replace: "\treturn null;",
		tests: ["test/endpoints-section.test.ts"],
	},
	{
		name: "a write claims it lands at once",
		file: "web/src/features/settings/EndpointsSection.tsx",
		find: "\t\t\tsetNotice(\"已写入 settings.json；pi 下次启动时生效（在上面的供应商面板里可以现在重载）。\");",
		replace: "\t\t\tsetNotice(\"已写入 settings.json\");",
		tests: ["test/endpoints-section.test.ts"],
	},
	{
		name: "an empty patch is still written",
		file: "web/src/features/settings/EndpointsSection.tsx",
		find: "\t\tif (Object.keys(patch).length === 0) return;",
		replace: "\t\tif (false) return;",
		tests: ["test/endpoints-section.test.ts"],
	},
	{
		name: "abandoning a draft leaves it on screen",
		file: "web/src/features/settings/EndpointsSection.tsx",
		find: "\t\t\t\t\t\t\tonClick={() => setDraft(saved)}",
		replace: "\t\t\t\t\t\t\tonClick={() => undefined}",
		tests: ["test/endpoints-section.test.ts"],
	},
	{
		name: "the theme never reaches the document",
		file: "web/src/state/effects.ts",
		find: "\t\tdocument.documentElement.setAttribute(\"data-theme\", state.theme);",
		replace: "\t\tvoid state.theme;",
		tests: ["test/effects.test.ts"],
	},
	{
		name: "an extension's title is never given back",
		file: "web/src/state/effects.ts",
		find: "\t\tdocument.title = state.extensionTitle ?? pageTitle;",
		replace: "\t\tdocument.title = state.extensionTitle ?? \"\";",
		tests: ["test/effects.test.ts"],
	},
	{
		name: "the session on screen is not remembered for the next visit",
		file: "web/src/state/effects.ts",
		find: "\t\tif (sessionFile !== null && cwd !== undefined) writeLastSession(cwd, sessionFile);",
		replace: "\t\tvoid sessionFile;",
		tests: ["test/effects.test.ts"],
	},
	{
		name: "the queue is never written back to the browser",
		file: "web/src/state/effects.ts",
		find: "\t\twriteLocalQueue(state.session?.sessionFile ?? null, state.localQueue);",
		replace: "\t\tvoid state.localQueue;",
		tests: ["test/effects.test.ts"],
	},
	{
		name: "the reconnect backoff never grows",
		file: "web/src/state/effects.ts",
		find: "\t\t\t\t\t\tdelay = Math.min(delay * 2, RECONNECT_MAX_DELAY_MS);",
		replace: "\t\t\t\t\t\tdelay = RECONNECT_DELAY_MS;",
		tests: ["test/effects.test.ts"],
	},
	{
		name: "a tab that found its bridge keeps probing anyway",
		file: "web/src/state/effects.ts",
		find: "\t\t\t\t\t\tif (apiClient.mode === \"bridge\") {",
		replace: "\t\t\t\t\t\tif (false) {",
		tests: ["test/effects.test.ts"],
	},
	{
		name: "an unauthenticated tab asks for its transcript anyway",
		file: "web/src/state/effects.ts",
		find: "\t\t\t\tif (auth.required && !auth.authenticated) return undefined;",
		replace: "\t\t\t\tif (false) return undefined;",
		tests: ["test/effects.test.ts"],
	},
	{
		name: "a deleted session keeps its transcript on screen",
		file: "web/src/state/effects.ts",
		find: "\t\t\t\t\tif (painted === undefined || stillListed) return;",
		replace: "\t\t\t\t\tif (true) return;",
		tests: ["test/effects.test.ts"],
	},
	{
		name: "the last session of a workspace is rewritten on every paint",
		file: "web/src/state/queue.ts",
		find: "\t\tif (all[cwd] === path) return;",
		replace: "\t\tif (false) return;",
		tests: ["test/queue-memory.test.ts"],
	},
	{
		name: "a remembered session is offered back after it was deleted",
		file: "web/src/state/queue.ts",
		find: "\treturn listed ? remembered : null;",
		replace: "\treturn remembered;",
		tests: ["test/queue-memory.test.ts"],
	},
	{
		name: "an emptied queue is left behind as an empty list",
		file: "web/src/state/queue.ts",
		find: "\t\tif (items.length === 0) globalThis.localStorage?.removeItem(key);",
		replace: "\t\tif (false) globalThis.localStorage?.removeItem(key);",
		tests: ["test/queue-memory.test.ts"],
	},
	{
		name: "a hand-edited queue row is trusted as it stands",
		file: "web/src/state/queue.ts",
		find: "\t\treturn Array.isArray(parsed) ? parsed.filter(isQueueItem) : [];",
		replace: "\t\treturn Array.isArray(parsed) ? (parsed as QueueItem[]) : [];",
		tests: ["test/queue-memory.test.ts"],
	},
	{
		name: "a queue row with an unknown mode is kept",
		file: "web/src/state/queue.ts",
		find: "\t\t(item.mode === \"steer\" || item.mode === \"followUp\")",
		replace: "\t\t(item.mode !== undefined)",
		tests: ["test/queue-memory.test.ts"],
	},
	{
		name: "a queue is written for a session that has no file",
		file: "web/src/state/queue.ts",
		find: "\tif (sessionFile === null) return;",
		replace: "\tif (false) return;",
		tests: ["test/queue-memory.test.ts"],
	},
	{
		name: "storage that refuses to be read takes the paint down with it",
		file: "web/src/state/queue.ts",
		find: "\t} catch {\n\t\treturn {};",
		replace: "\t} catch {\n\t\tthrow new Error(\"no storage\");",
		tests: ["test/queue-memory.test.ts"],
	},
	{
		name: "a bridge that already answered is dropped for the demo after a reset",
		file: "web/src/api/adaptive-client.ts",
		find: "\t\t\t\tif (everBridge) throw error;",
		replace: "\t\t\t\tif (false) throw error;",
		tests: ["test/adaptive-client.test.ts"],
	},
	{
		name: "the demo build probes for a bridge anyway",
		file: "web/src/api/adaptive-client.ts",
		find: "\t\tif (options.demoOnly === true) {\n\t\t\tactive = await loadDemo();\n\t\t\treturn active;\n\t\t}",
		replace: "\t\tif (false) {\n\t\t\tactive = await loadDemo();\n\t\t\treturn active;\n\t\t}",
		tests: ["test/adaptive-client.test.ts"],
	},
	{
		name: "one refused probe is enough to settle for the demo",
		file: "web/src/api/adaptive-client.ts",
		find: "\t\t\t\tif (Date.now() >= deadline) {",
		replace: "\t\t\t\tif (true) {",
		tests: ["test/adaptive-client.test.ts"],
	},
	{
		name: "the startup grace never expires",
		file: "web/src/api/adaptive-client.ts",
		find: "\t\tconst deadline = Date.now() + (options.probeGraceMs ?? 4_000);",
		replace: "\t\tconst deadline = Date.now() + 1_000_000;",
		tests: ["test/adaptive-client.test.ts"],
	},
	{
		name: "the demo chunk is imported twice by two calls that start together",
		file: "web/src/api/adaptive-client.ts",
		find: "\t\t\tdemoLoad ??= typeof demo === \"function\" ? demo() : Promise.resolve(demo);",
		replace: "\t\t\tdemoLoad = typeof demo === \"function\" ? demo() : Promise.resolve(demo);",
		tests: ["test/adaptive-client.test.ts"],
	},
	{
		name: "a reset keeps the transport it was supposed to forget",
		file: "web/src/api/adaptive-client.ts",
		find: "\t\t\tactive = null;",
		replace: "\t\t\tactive = active;",
		tests: ["test/adaptive-client.test.ts"],
	},
	{
		name: "the workspace and the session never reach the bridge",
		file: "web/src/api/adaptive-client.ts",
		find: "\t\tsetWorkspace(cwd: string | null): void {\n\t\t\tbridge.setWorkspace(cwd);\n\t\t},",
		replace: "\t\tsetWorkspace(_cwd: string | null): void {\n\t\t},",
		tests: ["test/adaptive-client.test.ts"],
	},
	{
		name: "a subscription that was dropped still opens one",
		file: "web/src/api/adaptive-client.ts",
		find: "\t\t\t\tif (!closed) stop = transport.subscribe(onEvent, onLink);",
		replace: "\t\t\t\tif (true) stop = transport.subscribe(onEvent, onLink);",
		tests: ["test/adaptive-client.test.ts"],
	},
	{
		name: "every call probes the bridge again",
		file: "web/src/api/adaptive-client.ts",
		find: "\t\tif (active !== null) return active;",
		replace: "\t\tif (false) return active;",
		tests: ["test/adaptive-client.test.ts"],
	},
	{
		name: "an answered auth does not count as a bridge",
		file: "web/src/api/adaptive-client.ts",
		find: "\t\t\t// A bridge that answered its auth status is the transport this tab talks to.\n\t\t\tactive = bridge;\n\t\t\teverBridge = true;",
		replace: "\t\t\t// A bridge that answered its auth status is the transport this tab talks to.",
		tests: ["test/adaptive-client.test.ts"],
	},
	{
		name: "the console reports itself as the demo before anything was chosen",
		file: "web/src/api/adaptive-client.ts",
		find: "\t\t\treturn demoTransport !== null && active === demoTransport ? \"demo\" : \"bridge\";",
		replace: "\t\t\treturn \"demo\";",
		tests: ["test/adaptive-client.test.ts"],
	},
	{
		name: "a refused RPC command is handed back as a success",
		file: "server/pi-process.ts",
		find: "\t\tif (!response.success) throw new Error(response.error ?? \"pi rejected the command\");",
		replace: "\t\tif (false) throw new Error(response.error ?? \"pi rejected the command\");",
		tests: ["test/pi-process.test.ts"],
	},
	{
		name: "a session event never reaches a subscriber",
		file: "server/pi-process.ts",
		find: "\t\tfor (const listener of [...this.listeners]) listener(message);",
		replace: "\t\tfor (const listener of []) listener(message);",
		tests: ["test/pi-process.test.ts"],
	},
	{
		name: "a child that dies during startup is treated as started",
		file: "server/pi-process.ts",
		find: "\t\t\tchild.once(\"exit\", () => {\n\t\t\t\tclearTimeout(timer);\n\t\t\t\treject(new Error(`pi exited during startup: ${this.stderr()}`));\n\t\t\t});",
		replace: "\t\t\tchild.once(\"exit\", () => {\n\t\t\t\tclearTimeout(timer);\n\t\t\t});",
		tests: ["test/pi-process.test.ts"],
	},
	{
		name: "a child that ignores SIGTERM is never killed",
		file: "server/pi-process.ts",
		find: "\t\t\t\tchild.kill(\"SIGKILL\");",
		replace: "\t\t\t\tchild.kill(\"SIGTERM\");",
		tests: ["test/pi-process.test.ts"],
	},
	{
		name: "the response ceiling does not say which command timed out",
		file: "server/pi-process.ts",
		find: "\t\t\t\treject(new Error(`timed out waiting for \"${String(command.type)}\" response: ${this.stderr()}`));",
		replace: "\t\t\t\treject(new Error(`timed out waiting for a response: ${this.stderr()}`));",
		tests: ["test/pi-process.test.ts"],
	},
	{
		name: "a send writes into a pipe that was closed under it",
		file: "server/pi-process.ts",
		find: "\t\tif (child === null || child.stdin === null || child.stdin.destroyed) {",
		replace: "\t\tif (child === null || child.stdin === null) {",
		tests: ["test/pi-process.test.ts"],
	},
	{
		name: "stopping a process that was never started still kills something",
		file: "server/pi-process.ts",
		find: "\t\tconst child = this.child;\n\t\tif (child === null) return;",
		replace: "\t\tconst child = this.child;\n\t\tif (false) return;",
		tests: ["test/pi-process.test.ts"],
	},
	{
		name: "an exit is never reported to the listeners",
		file: "server/pi-process.ts",
		find: "\t\t\tfor (const listener of [...this.exitListeners]) listener();",
		replace: "\t\t\tfor (const listener of []) listener();",
		tests: ["test/pi-process.test.ts"],
	},
	{
		name: "picking another session leaves the demo's answer running",
		file: "web/src/api/mock-transport.ts",
		find: "\t\tthis.session = sessionFile;\n\t\tthis.stopTurn();",
		replace: "\t\tthis.session = sessionFile;",
		tests: ["test/demo-transport.test.ts"],
	},
	{
		name: "a second demo prompt runs alongside the first",
		file: "web/src/api/mock-transport.ts",
		find: "\t\tthis.stopTurn();\n\t\tthis.running = true;",
		replace: "\t\tthis.running = true;",
		tests: ["test/demo-transport.test.ts"],
	},
	{
		name: "the demo's stop button only flips a flag and lets the answer run on",
		file: "web/src/api/mock-transport.ts",
		find: "\t\tthis.stopTurn();\n\t\tthis.running = false;\n\t\tthis.emit({ type: \"agent_end\", messages: [], willRetry: false });",
		replace: "\t\tthis.running = false;\n\t\tthis.emit({ type: \"agent_end\", messages: [], willRetry: false });",
		tests: ["test/demo-transport.test.ts"],
	},
	{
		name: "the demo reports a running process after everything was stopped",
		file: "web/src/api/mock-transport.ts",
		find: "\t\tthis.stopped = true;",
		replace: "\t\tthis.stopped = false;",
		tests: ["test/demo-transport.test.ts"],
	},
	{
		name: "opening a session leaves the demo's process stopped",
		file: "web/src/api/mock-transport.ts",
		find: "\t\tthis.session = path;\n\t\tthis.stopped = false;",
		replace: "\t\tthis.session = path;",
		tests: ["test/demo-transport.test.ts"],
	},
	{
		name: "the demo's link is only reported once something happens",
		file: "web/src/api/mock-transport.ts",
		find: "\t\tonLink?.(true);\n",
		replace: "",
		tests: ["test/demo-transport.test.ts"],
	},
	{
		name: "a new demo session keeps the old transcript",
		file: "web/src/api/mock-transport.ts",
		find: "\t\tthis.messages = [];",
		replace: "",
		tests: ["test/demo-transport.test.ts"],
	},
	{
		name: "the demo's two queue modes write to the same switch",
		file: "web/src/api/mock-transport.ts",
		find: "\t\tthis.steeringMode = mode;",
		replace: "\t\tthis.followUpMode = mode;",
		tests: ["test/demo-transport.test.ts"],
	},
	{
		name: "the console is drawn before the bridge says whether it wants a password",
		file: "web/src/App.tsx",
		find: "\tif (!state.authKnown) {",
		replace: "\tif (false) {",
		tests: ["test/app-shell.test.ts"],
	},
	{
		name: "an unauthenticated console is drawn instead of the login page",
		file: "web/src/App.tsx",
		find: "\tif (state.auth.required && !state.auth.authenticated) return <LoginPage />;",
		replace: "\tif (false) return <LoginPage />;",
		tests: ["test/app-shell.test.ts"],
	},
	{
		name: "the first Esc stops the turn instead of asking",
		file: "web/src/App.tsx",
		find: "\t\t\tif (armedRef.current) {",
		replace: "\t\t\tif (true) {",
		tests: ["test/app-shell.test.ts"],
	},
	{
		name: "an armed Esc never goes back to unarmed",
		file: "web/src/App.tsx",
		find: "\t\t\t}, ESC_ARM_MS);",
		replace: "\t\t\t}, 100000);",
		tests: ["test/app-shell.test.ts"],
	},
	{
		name: "Esc behind a dialog also stops the turn",
		file: "web/src/App.tsx",
		find: "\t\t\t\tif (event.defaultPrevented || overlayOpen()) return;",
		replace: "\t\t\t\tif (event.defaultPrevented) return;",
		tests: ["test/app-shell.test.ts"],
	},
	{
		name: "Ctrl+I opens the session monitor and never closes it",
		file: "web/src/App.tsx",
		find: "\t\t\t\tsetInspector(state.inspector === \"session\" ? null : \"session\");",
		replace: "\t\t\t\tsetInspector(\"session\");",
		tests: ["test/app-shell.test.ts"],
	},
	{
		name: "Ctrl+B only ever expands the rail",
		file: "web/src/App.tsx",
		find: "\t\t\t\tsetSidebarCollapsed(!state.sidebarCollapsed);",
		replace: "\t\t\t\tsetSidebarCollapsed(false);",
		tests: ["test/app-shell.test.ts"],
	},
	{
		name: "Ctrl+K searches in a rail that is still collapsed",
		file: "web/src/App.tsx",
		find: "\t\t\t\tsetSidebarCollapsed(false);\n\t\t\t\twindow.setTimeout(() => searchInputRef.current?.focus(), 60);",
		replace: "\t\t\t\twindow.setTimeout(() => searchInputRef.current?.focus(), 60);",
		tests: ["test/app-shell.test.ts"],
	},
	{
		name: "Enter on an empty field neither sends nor stops the run",
		file: "web/src/features/stream/EngineeringComposer.tsx",
		find: "\t\tif (text.length === 0 && attachments.length === 0 && inlined.length === 0) {",
		replace: "\t\tif (false) {",
		tests: ["test/composer-input.test.ts"],
	},
	{
		name: "Shift+Enter sends the draft instead of starting a new line",
		file: "web/src/features/stream/composer/keyboard.ts",
		find: "\tif (key === \"Enter\" && !shiftKey) return commandCount > 0 ? { type: \"accept-command\" } : { type: \"send\" };",
		replace: "\tif (key === \"Enter\") return commandCount > 0 ? { type: \"accept-command\" } : { type: \"send\" };",
		tests: ["test/composer-input.test.ts"],
	},
	{
		name: "a prompt typed during a turn is sent into it instead of queued",
		file: "web/src/state/actions.ts",
		find: "\t\tif (busy && (options?.behavior ?? \"followUp\") !== \"steer\") {",
		replace: "\t\tif (false) {",
		tests: ["test/composer-input.test.ts"],
	},
	{
		name: "a failed send loses what the operator typed",
		file: "web/src/state/turns.ts",
		find: "\t\t\tpending: false,\n\t\t\trunning: false,\n\t\t\tdraft: text,\n\t\t};",
		replace: "\t\t\tpending: false,\n\t\t\trunning: false,\n\t\t\tdraft: \"\",\n\t\t};",
		tests: ["test/composer-input.test.ts"],
	},
	{
		name: "a slash command the console answers is sent to pi as a prompt",
		file: "web/src/features/stream/EngineeringComposer.tsx",
		find: "\t\t\tif (runCommand(name)) return;",
		replace: "\t\t\tif (false && runCommand(name)) return;",
		tests: ["test/composer-input.test.ts"],
	},
	{
		name: "a saved API key is echoed back in the provider snapshot",
		file: "server/providers/catalog.ts",
		find: "\t\t\tcredential: credentialOf(id, undefined, auth, process.env),",
		replace: "\t\t\tcredential: (auth[id]?.key as string | undefined) ?? credentialOf(id, undefined, auth, process.env),",
		tests: ["test/provider-credentials.test.ts"],
	},
	{
		name: "saving a key overwrites an account login",
		file: "server/providers/credentials.ts",
		find: "\tif (existing?.type === \"oauth\" && key !== null) {",
		replace: "\tif (false) {",
		tests: ["test/provider-credentials.test.ts"],
	},
	{
		name: "clearing a key leaves the provider entry behind",
		file: "server/providers/credentials.ts",
		find: "\t\tconst remaining = { ...auth };\n\t\tdelete remaining[id];\n\t\tawait writeObject(path, remaining);\n\t} else {",
		replace: "\t\tawait writeObject(path, { ...auth, [id]: {} });\n\t} else {",
		tests: ["test/provider-credentials.test.ts"],
	},
	{
		name: "a session switch starts pi before it paints the file",
		file: "web/src/state/paint-actions.ts",
		find: "\t\t\tconst painted = await client.bootstrap();\n\t\t\tif (newestPaint === path) dispatch({ type: \"set_session\", payload: painted });",
		replace: "\t\t\tconst painted = null;\n\t\t\tif (painted !== null) dispatch({ type: \"set_session\", payload: painted });",
		tests: ["test/sidebar-tree.test.ts"],
	},
	{
		name: "the row being read is not marked as the one being read",
		file: "web/src/features/sidebar/ProjectGroup.tsx",
		find: "\t\t\t\t\tdata-active={sessionActive ? \"true\" : \"false\"}",
		replace: "\t\t\t\t\tdata-active=\"false\"",
		tests: ["test/sidebar-tree.test.ts"],
	},
	{
		name: "the sidebar filter is ignored",
		file: "web/src/features/sidebar/sidebar-selection.ts",
		find: "\tif (query.length === 0) return entries;",
		replace: "\tif (true) return entries;",
		tests: ["test/sidebar-selection.test.ts"],
	},
	{
		name: "a filtered group stays collapsed over the match it holds",
		file: "web/src/features/sidebar/sidebar-selection.ts",
		find: "\tif (query.length > 0) return true;",
		replace: "\tif (false) return true;",
		tests: ["test/sidebar-selection.test.ts"],
	},
	{
		name: "a row menu is drawn below the window",
		file: "web/src/features/sidebar/sidebar-selection.ts",
		find: "\t\ttop: Math.min(rect.bottom + 4, window.innerHeight - 140),",
		replace: "\t\ttop: rect.bottom + 4,",
		tests: ["test/sidebar-selection.test.ts"],
	},
	{
		name: "every group renders the one open session menu",
		file: "web/src/features/sidebar/sidebar-selection.ts",
		find: "\treturn entry.sessions.some((session) => session.path === menuPath) ? menuPath : null;",
		replace: "\treturn menuPath;",
		tests: ["test/sidebar-selection.test.ts"],
	},
	{
		name: "a live row says a turn is running behind it whatever the bridge reported",
		file: "web/src/features/sidebar/sidebar-selection.ts",
		find: "\t\tfor (const session of workspace.sessions) busy.set(session.path, session.busy);",
		replace: "\t\tfor (const session of workspace.sessions) busy.set(session.path, true);",
		tests: ["test/sidebar-selection.test.ts"],
	},
	{
		name: "Enter sends the draft while a / list is open instead of accepting the row",
		file: "web/src/features/stream/composer/keyboard.ts",
		find: "\t\tif (key === \"Tab\") return { type: \"accept-command\" };",
		replace: "\t\tif (key === \"Tab\") return { type: \"ignore\" };",
		tests: ["test/composer.test.ts"],
	},
	{
		name: "a command pi reports twice is offered twice",
		file: "web/src/features/stream/composer/completion.ts",
		find: "\t\t.filter((command) => !LOCAL_COMMANDS.some((known) => known.name === command.name))",
		replace: "\t\t.filter(() => true)",
		tests: ["test/composer.test.ts"],
	},
	{
		name: "a mention accepted for a directory has no trailing slash",
		file: "web/src/features/stream/composer/completion.ts",
		find: "\t\t\tlabel: entry.isDir ? `@${entry.path}/` : `@${entry.path}`,",
		replace: "\t\t\tlabel: `@${entry.path}`,",
		tests: ["test/composer.test.ts"],
	},
	{
		name: "an attachment over the cap is dropped without saying so",
		file: "web/src/features/stream/composer/attachments.ts",
		find: "\t\tdropped: Math.max(0, incoming.length - room),",
		replace: "\t\tdropped: 0,",
		tests: ["test/composer.test.ts"],
	},
	{
		name: "a reader who scrolled up is still treated as following the tail",
		file: "web/src/features/stream/useTurnList.ts",
		find: "\t\t\tconst pinned = distance < 72;",
		replace: "\t\t\tconst pinned = true;",
		tests: ["test/turn-list.test.ts"],
	},
	{
		name: "a session switch keeps the scroll position of the last conversation",
		file: "web/src/features/stream/useTurnList.ts",
		find: "\t}, [sessionFile]);",
		replace: "\t}, []);",
		tests: ["test/turn-list.test.ts"],
	},
	{
		name: "the elapsed clock keeps ticking over a finished conversation",
		file: "web/src/features/stream/useTurnList.ts",
		find: "\t\tif (!running) return;",
		replace: "\t\tif (false) return;",
		tests: ["test/turn-list.test.ts"],
	},
	{
		name: "a jump to an old turn is not offered as a way back to the tail",
		file: "web/src/features/stream/useTurnList.ts",
		find: "\t\tsetShowJumpBottom(true);",
		replace: "\t\tsetShowJumpBottom(false);",
		tests: ["test/turn-list.test.ts"],
	},
	{
		name: "leaving one dot clears the dot the pointer moved to",
		file: "web/src/features/stream/useTurnList.ts",
		find: "\t\t(turnId: string) => setHoveredTurnId((previous) => (previous === turnId ? null : previous)),",
		replace: "\t\t(turnId: string) => setHoveredTurnId(null),",
		tests: ["test/turn-list.test.ts"],
	},
	{
		name: "the page is asked for one turn later than the one it starts at",
		file: "web/src/state/paint-actions.ts",
		find: "\t\t\t\tconst page = await client.messagePage(oldest);",
		replace: "\t\t\t\tconst page = await client.messagePage(oldest - 1);",
		tests: ["test/transcript-view.test.ts"],
	},
	{
		name: "the older-page banner is drawn whether or not an older page exists",
		file: "web/src/features/stream/InferenceStream.tsx",
		find: "\t\t\t\t\t\t\t\t{state.hasMore ? (",
		replace: "\t\t\t\t\t\t\t\t{true ? (",
		tests: ["test/transcript-view.test.ts"],
	},
	{
		name: "a turn is identified by the moment it started rather than by its number",
		file: "web/src/state/wire.ts",
		find: "\t\t\tid: `turn_${index}`,",
		replace: "\t\t\tid: `turn_${index}_${startedAt ?? 0}`,",
		tests: ["test/wire.test.ts"],
	},
	{
		name: "a window is centred on the newest turn whatever the reader is reading",
		file: "web/src/features/stream/turnFacts.ts",
		find: "\tconst center = activeIndex === -1 ? nodes.length - 1 : activeIndex;",
		replace: "\tconst center = nodes.length - 1;",
		tests: ["test/turn-rail.test.ts"],
	},
	{
		name: "a run with no active turn is not waiting for one",
		file: "web/src/features/stream/turnFacts.ts",
		find: "\treturn input.pending || (input.running && input.activeTurnId === null);",
		replace: "\treturn input.pending;",
		tests: ["test/turn-facts.test.ts", "test/transcript-view.test.ts"],
	},
	{
		name: "a page carries the folds of every page above it",
		file: "server/sessions/page.ts",
		find: "\t\t\t\tseam.boundary >= start &&",
		replace: "\t\t\t\tseam.boundary >= 0 &&",
		tests: ["test/messages-page.test.ts", "test/sessions.test.ts"],
	},
	{
		name: "a page of turns is not clamped to the ceiling",
		file: "server/api/session/transcript.ts",
		find: "\treturn transcriptPage(transcript, before ?? total, Math.min(turns ?? TURNS_PER_PAGE, MAX_PAGE_TURNS));",
		replace: "\treturn transcriptPage(transcript, before ?? total, turns ?? TURNS_PER_PAGE);",
		tests: ["test/messages-page.test.ts", "test/session-pool.test.ts"],
	},
	{
		name: "another workspace's frames reach this transcript",
		file: "web/src/state/effects.ts",
		find: "\t\t\tif (workspace !== undefined && workspace !== activeCwdRef.current) return;",
		replace: "\t\t\tif (workspace !== undefined && workspace !== activeCwdRef.current && false) return;",
		tests: ["test/session-isolation.test.ts"],
	},
	{
		name: "another session's tokens land in the transcript on screen",
		file: "web/src/state/effects.ts",
		find: "\t\t\tif (session !== undefined && session !== activeSessionRef.current) {",
		replace: "\t\t\tif (session !== undefined && session !== activeSessionRef.current && false) {",
		tests: ["test/session-isolation.test.ts"],
	},
	{
		name: "every link report repaints, even one that never went down",
		file: "web/src/state/effects.ts",
		find: "\t\t\tif (up && wasDown) {",
		replace: "\t\t\tif (up) {",
		tests: ["test/session-isolation.test.ts"],
	},
	{
		name: "a question row is drawn even when the turn continues one",
		file: "web/src/features/stream/TurnBlock.tsx",
		find: "\t\t\t\t{turn.userPrompt.trim() ? (",
		replace: "\t\t\t\t{turn.userPrompt !== undefined ? (",
		tests: ["test/turn-render.test.ts"],
	},
	{
		name: "a folded turn hides the seams inside its work",
		file: "web/src/features/stream/rows.ts",
		find: '\t\tif (row.kind === "seams") {',
		replace: '\t\tif (row.kind === "reads") {',
		tests: ["test/turn-render.test.ts", "test/compaction-seams.test.ts"],
	},
	{
		name: "a turn of pure prose is folded into a row claiming no work",
		file: "web/src/features/stream/rows.ts",
		find: "\t\tif (stepTotal(counts) === 0) {",
		replace: "\t\tif (stepTotal(counts) === 0 && false) {",
		tests: ["test/turn-render.test.ts", "test/compaction-seams.test.ts"],
	},
	{
		name: "a page numbers itself from the turns it painted instead of the ones before it",
		file: "server/sessions/page.ts",
		find: "\tconst turnOffset = transcript.messages.slice(0, start).filter((message) => message.role === \"user\").length;",
		replace: "\tconst turnOffset = transcript.messages.slice(start).filter((message) => message.role === \"user\").length;",
		tests: ["test/paging-roundtrip.test.ts", "test/messages-page.test.ts"],
	},
	{
		name: "an older page is rebased onto ids the painted page already uses",
		file: "web/src/state/reducer.ts",
		find: "\t\t\t\t(turn, index) => ({ ...turn, id: `turn_${action.oldestOffset}_${index + 1}` }),",
		replace: "\t\t\t\t(turn, index) => ({ ...turn, id: `turn_${index + 1}` }),",
		tests: ["test/paging-roundtrip.test.ts"],
	},
	{
		name: "a live session is painted from the list a fold shrank",
		file: "server/api/session/bootstrap.ts",
		find: "\tconst source = history.length > 0 ? history : messages.messages;",
		replace: "\tconst source = messages.messages;",
		tests: ["test/session-pool.test.ts"],
	},
	{
		name: "a fold is placed at the top of the log instead of where it happened",
		file: "server/api/session/bootstrap.ts",
		find: '\t\tif (entry.type === "message") {',
		replace: '\t\tif (entry.type === "message" && false) {',
		tests: ["test/session-pool.test.ts", "test/compaction-seams.test.ts"],
	},
	{
		name: "a prompt of pictures alone is drawn as an empty question",
		file: "web/src/state/wire.ts",
		find: '\treturn images === 0 ? "" : `[${images} 张图片]`;',
		replace: '\treturn "";',
		tests: ["test/wire.test.ts"],
	},
	{
		name: "a user message that says nothing still opens a turn",
		file: "web/src/state/wire.ts",
		find: "\t\t\tif (prompt.length === 0) continue;",
		replace: "\t\t\tif (prompt.length === 0 && false) continue;",
		tests: ["test/wire.test.ts"],
	},
	{
		name: "a fold is placed by timestamp again, so it lands at the end of a turn",
		file: "web/src/state/wire.ts",
		find: "\t\tplaceSeamsBefore(index);",
		replace: "\t\tvoid index;",
		tests: ["test/compaction-seams.test.ts", "test/wire.test.ts"],
	},
	{
		name: "folding an old turn hides the seam inside its work",
		file: "web/src/features/stream/rows.ts",
		find: '\t\tif (row.kind === "seams") {',
		replace: '\t\tif (row.kind === "reads") {',
		tests: ["test/compaction-seams.test.ts"],
	},
	{
		name: "a fold in progress is counted with the finished ones",
		file: "web/src/features/stream/rows.ts",
		find: '\t\t\tif (entry.state === "running") {',
		replace: '\t\t\tif (entry.state === "done") {',
		tests: ["test/compaction-seams.test.ts"],
	},
	{
		name: "the transcript grows past its window",
		file: "web/src/state/reducer.ts",
		find: "\tconst kept = next.turns.slice(-MAX_TURNS);",
		replace: "\tconst kept = next.turns;",
		tests: ["test/turn-window.test.ts"],
	},
	{
		name: "a page is cut by message count instead of by turns",
		file: "server/sessions/page.ts",
		find: "export const TURNS_PER_PAGE = 5;",
		replace: "export const TURNS_PER_PAGE = 30;",
		tests: ["test/messages-page.test.ts", "test/session-pool.test.ts"],
	},
	{
		name: "a page starts after the question instead of on it",
		file: "server/sessions/page.ts",
		find: "\t\tif (seen === Math.max(1, Math.trunc(turns))) return index;",
		replace: "\t\tif (seen === Math.max(1, Math.trunc(turns))) return index + 1;",
		tests: ["test/messages-page.test.ts"],
	},
	{
		name: "a turn is counted from the answer instead of from the question",
		file: "server/sessions/page.ts",
		find: '\t\tif (messages[index]?.role !== "user") continue;',
		replace: '\t\tif (messages[index]?.role !== "assistant") continue;',
		tests: ["test/messages-page.test.ts"],
	},
	{
		name: "a stop leaves the console believing the process is alive",
		file: "web/src/state/paint-actions.ts",
		find: '				dispatch({ type: "set_process", process: "stopped" });',
		replace: '				void 0;',
		tests: ["test/paint-actions.test.ts"],
	},
	{
		name: "a page joins the fold marker instead of the cut turn",
		file: "web/src/state/reducer.ts",
		find: '			const head = state.turns.find((turn) => turn.id !== "turn_compaction");',
		replace: '			const head = state.turns[0];',
		tests: ["test/reducer.test.ts"],
	},
	{
		name: "a settled run is failed by an error it inherited",
		file: "web/src/state/events.ts",
		find: '			const failed = state.turns.at(-1)?.status === "error";',
		replace: '			const failed = state.turns.some((turn) => turn.status === "error");',
		tests: ["test/reducer.test.ts"],
	},
	{
		name: "an older click paints over a newer one",
		file: "web/src/state/paint-actions.ts",
		find: '			const opened = await client.openSession(cwd, path);\n			if (newestPaint !== path) return;',
		replace: '			const opened = await client.openSession(cwd, path);\n			if (newestPaint !== path && false) return;',
		tests: ["test/paint-actions.test.ts"],
	},
	{
		name: "a fresh tab claims it lost a link it never had",
		file: "web/src/state/types.ts",
		find: '\tconnection: "connecting",',
		replace: '\tconnection: "reconnecting",',
		tests: ["test/reducer.test.ts"],
	},
	{
		name: "one refused probe settles for the demo while the bridge is still starting",
		file: "web/src/api/adaptive-client.ts",
		find: "const deadline = Date.now() + (options.probeGraceMs ?? 4_000);",
		replace: "const deadline = Date.now();",
		tests: ["test/adaptive-client.test.ts"],
	},
	{
		name: "the telemetry refresh starts a pi process",
		file: "server/api/session/runtime.ts",
		find: '			? context.pool.get(request.session)',
		replace: '			? (await context.pool.open(request.cwd, request.session), context.pool.get(request.session))',
		tests: ["test/read-path.test.ts"],
	},
	{
		name: "a prompt with a missing attachment starts a process first",
		file: "server/api/session/prompt.ts",
		find: '	const cwd = await resolveWorkspacePath(request.cwd);',
		replace: '	const cwd = (await context.pool.open(request.cwd, request.session)).cwd;',
		tests: ["test/read-path.test.ts"],
	},
	{
		name: "two clicks on one session start two processes",
		file: "server/session-pool.ts",
		find: '		const inFlight = this.opening.get(key);',
		replace: '		const inFlight: Promise<SessionEntry> | undefined = undefined;',
		tests: ["test/read-path.test.ts"],
	},
	{
		name: "a provider write tells no other tab",
		file: "server/api/providers.ts",
		find: '	context.pool.notify({ type: "config_changed" });',
		replace: '	void 0;',
		tests: ["test/read-path.test.ts"],
	},
	{
		name: "the entrance draws the transcript line before the payload lands",
		file: "web/src/features/auth/boot.ts",
		find: '	if (!state.authKnown) return "bridge";',
		replace: '	if (!state.authKnown) return "session";',
		tests: ["test/boot-phase.test.ts"],
	},
	{
		name: "the entrance lifts on a payload that arrived before the frame finished drawing",
		file: "web/src/features/auth/boot.ts",
		find: '	return input.phase === "ready" && input.floorReached;',
		replace: '	return input.phase === "ready";',
		tests: ["test/boot-phase.test.ts"],
	},
	{
		name: "the entrance lifts without a payload, so a slow bridge shows an empty console",
		file: "web/src/features/auth/boot.ts",
		find: '	return input.phase === "ready" && input.floorReached;',
		replace: "	return input.floorReached;",
		tests: ["test/boot-phase.test.ts"],
	},
	{
		name: "the readout calls no line the one being read",
		file: "web/src/features/auth/boot.ts",
		find: '	const waitingOn: BootLine = phase === "bridge" ? "bridge" : "session";',
		replace: '	const waitingOn: BootLine = "session";',
		tests: ["test/boot-phase.test.ts"],
	},
	{
		name: "the entrance calls a payload ready before any was painted",
		file: "web/src/features/auth/boot.ts",
		find: '	return state.paintedOnce ? "ready" : "session";',
		replace: '	return "ready";',
		tests: ["test/boot-phase.test.ts"],
	},
	{
		name: "a switch deletes an empty session that still has turns on screen",
		file: "web/src/state/paint-actions.ts",
		find: "if (unsulliedSession(current) === null) return;",
		replace: "if (current.session === null || current.session.messageCount > 0) return;",
		tests: ["test/paint-actions.test.ts"],
	},
	{
		name: "the empty session in demo mode is deleted",
		file: "web/src/state/paint-actions.ts",
		find: "if (client.mode === \"demo\") return;",
		replace: "if (client.mode === \"never\") return;",
		tests: ["test/paint-actions.test.ts"],
	},
	{
		name: "a turn number ignores the page offset",
		file: "web/src/state/turns.ts",
		find: "return (state.turns.at(-1)?.index ?? state.turnOffset) + 1;",
		replace: "return (state.turns.at(-1)?.index ?? 0) + 1;",
		tests: ["test/turn-numbering.test.ts"],
	},
	{
		name: "the session header is sent unencoded",
		file: "web/src/api/bridge.ts",
		find: "{ \"X-Pi-Session\": encodeURIComponent(this.session) }",
		replace: "{ \"X-Pi-Session\": this.session }",
		tests: ["test/bridge-headers.test.ts"],
	},
	{
		name: "the workspace query is sent unencoded",
		file: "web/src/api/bridge.ts",
		find: "`${path}${separator}cwd=${encodeURIComponent(this.cwd)}`",
		replace: "`${path}${separator}cwd=${this.cwd}`",
		tests: ["test/bridge-headers.test.ts"],
	},
	{
		name: "a compaction seam claims to be turn one on a paged session",
		file: "web/src/state/turns.ts",
		find: 'newTurn(state.turnOffset, "")',
		replace: 'newTurn(1, "")',
		tests: ["test/turn-numbering.test.ts"],
	},
	{
		name: "the workspace always owns the question mark",
		file: "web/src/api/bridge.ts",
		find: 'const separator = path.includes("?") ? "&" : "?";',
		replace: 'const separator = "?";',
		tests: ["test/bridge-headers.test.ts"],
	},
	{
		name: "an older page is appended with a bare ampersand",
		file: "web/src/api/bridge-requests.ts",
		find: 'core.scoped(`/api/messages?before=${before}`)',
		replace: '`${core.scoped("/api/messages")}&before=${before}`',
		tests: ["test/bridge-headers.test.ts"],
	},
	{
		name: "the new-session button trusts a stale message count",
		file: "web/src/state/paint-actions.ts",
		find: "if (session === null || session.messageCount > 0 || state.turns.length > 0) return null;",
		replace: "if (session === null || session.messageCount > 0) return null;",
		tests: ["test/paint-actions.test.ts"],
	},
	{
		name: "a page numbers its turns by position instead of by question",
		file: "web/src/state/wire.ts",
		find: "const index = Math.max(turnOffset + usersSeen, 1);",
		replace: "const index = Math.max(turnOffset + turns.length + 1, 1);",
		tests: ["test/turn-numbering.test.ts"],
	},
	{
		name: "a turn cut by a page boundary is drawn twice",
		file: "web/src/state/reducer.ts",
		find: 'tail !== undefined && head !== undefined && head.userPrompt === "" && head.index === tail.index',
		replace: "false",
		tests: ["test/turn-numbering.test.ts"],
	},
	{
		name: "a bridge without a password accepts a typed one",
		file: "server/auth.ts",
		find: "if (!auth.required || auth.password === undefined) return false;",
		replace: "if (auth.password !== undefined) return false;",
		tests: ["test/auth.test.ts"],
	},
	{
		name: "the login throttle closes after four wrong passwords",
		file: "server/auth.ts",
		find: "const MAX_FAILURES = 5;",
		replace: "const MAX_FAILURES = 4;",
		tests: ["test/auth.test.ts"],
	},
	{
		name: "the session cookie is sent cross-site",
		file: "server/auth.ts",
		find: "HttpOnly; SameSite=Strict; Max-Age=${MAX_AGE_SECONDS}",
		replace: "HttpOnly; SameSite=Lax; Max-Age=${MAX_AGE_SECONDS}",
		tests: ["test/auth.test.ts"],
	},
	{
		name: "a truncated secret file is trusted instead of replaced",
		file: "server/auth.ts",
		find: "if (trimmed.length >= 32) return trimmed;",
		replace: "if (trimmed.length >= 0) return trimmed;",
		tests: ["test/auth.test.ts"],
	},
	{
		name: "a wildcard bind starts without a password",
		file: "server/auth.ts",
		find: "if (isWildcardHost(host) && (password === undefined || password.length === 0)) {",
		replace: "if (false && (password === undefined || password.length === 0)) {",
		tests: ["test/auth.test.ts"],
	},
	{
		name: "a malformed escape in a static path is a file name",
		file: "server/static.ts",
		find: "	} catch {\n		return null;\n	}",
		replace: "	} catch {\n		decoded = pathname;\n	}",
		tests: ["test/static.test.ts"],
	},
	{
		name: "a static path may point above the web root",
		file: "server/static.ts",
		find: 'if (relative.startsWith("..")) return null;',
		replace: 'if (relative.length === 0) return null;',
		tests: ["test/static.test.ts"],
	},
	{
		name: "the shell is cached like a named asset",
		file: "server/static.ts",
		find: 'return file === named ? "public, max-age=3600" : "no-store";',
		replace: 'return "public, max-age=3600";',
		tests: ["test/static.test.ts"],
	},
	{
		name: "the session fence accepts a sibling directory with the same prefix",
		file: "server/sessions/files.ts",
		find: "if (!file.startsWith(`${root}${sep}`) || !file.endsWith(\".jsonl\")) {",
		replace: "if (!file.startsWith(root) || !file.endsWith(\".jsonl\")) {",
		tests: ["test/sessions.test.ts"],
	},
	{
		name: "an older page repeats the message the newer one starts with",
		file: "server/sessions/page.ts",
		find: "\t\tif (seen === Math.max(1, Math.trunc(turns))) return index;",
		replace: "\t\tif (seen === Math.max(1, Math.trunc(turns))) return index - 1;",
		tests: ["test/messages-page.test.ts", "test/sessions.test.ts"],
	},
	{
		name: "a page asked for without a before starts at the first message",
		file: "server/api/session/transcript.ts",
		find: "transcriptPage(transcript, before ?? total,",
		replace: "transcriptPage(transcript, before ?? 0,",
		tests: ["test/messages-page.test.ts"],
	},
	{
		name: "a before past the last message is allowed",
		file: "server/api/session/transcript.ts",
		find: "if (before !== undefined && (before < 0 || before > total)) {",
		replace: "if (before !== undefined && before < 0) {",
		tests: ["test/messages-page.test.ts"],
	},
	{
		name: "a turn count past the ceiling is honoured",
		file: "server/api/session/transcript.ts",
		find: "Math.min(turns ?? TURNS_PER_PAGE, MAX_PAGE_TURNS)",
		replace: "(turns ?? TURNS_PER_PAGE)",
		tests: ["test/messages-page.test.ts"],
	},
	{
		name: "the sidebar preview is cut at eighty characters",
		file: "server/sessions/discovery.ts",
		find: "const PREVIEW_LIMIT = 160;",
		replace: "const PREVIEW_LIMIT = 80;",
		tests: ["test/sessions.test.ts"],
	},
	{
		name: "a repeated notification stacks instead of folding",
		file: "web/src/state/notices.ts",
		find: "	const same = notices.findIndex(",
		replace: "	const same = -1;\n	const unused = notices.findIndex(",
		tests: ["test/extension-slots.test.ts"],
	},
	{
		name: "the notification list is never capped",
		file: "web/src/state/notices.ts",
		find: "	if (folded.length <= MAX_NOTICES) return folded;",
		replace: "	return folded;",
		tests: ["test/extension-slots.test.ts"],
	},
	{
		name: "an extension cannot clear the slot it owns",
		file: "web/src/state/events.ts",
		find: "	if (value === undefined || (typeof value === \"string\" && value.trim() === \"\")) delete next[key];",
		replace: "	if (value === undefined) delete next[key];\n	else if (typeof value === \"string\" && value.trim() === \"\") next[key] = value;",
		tests: ["test/extension-slots.test.ts"],
	},
	{
		name: "a subagent call summarises as its arguments JSON",
		file: "web/src/state/wire.ts",
		find: '	if (view.kind === "subagent") return',
		replace: '	if (view.kind === "subagent-unused") return',
		tests: ["test/wire.test.ts"],
	},
	{
		name: "a dialog never gives up on its own clock",
		file: "web/src/features/extension/queue.ts",
		find: "return timeout !== undefined && timeout > 0 ? timeout : null;",
		replace: "return null;",
		tests: ["test/extension-queue.test.ts"],
	},
	{
		name: "a page that lands after a switch is prepended anyway",
		file: "web/src/state/paint-actions.ts",
		find: "if (stateRef.current.session?.sessionFile !== painted) return;\n\t\t\t\tdispatch({\n\t\t\t\t\ttype: \"prepend_older\",",
		replace: "dispatch({\n\t\t\t\t\ttype: \"prepend_older\",",
		tests: ["test/paint-actions.test.ts"],
	},
	{
		name: "a failed page leaves the button saying it is loading",
		file: "web/src/state/paint-actions.ts",
		find: "if (stateRef.current.session?.sessionFile === painted) {\n\t\t\t\t\tdispatch({ type: \"set_loading_older\", loading: false });",
		replace: "if (false) {\n\t\t\t\t\tdispatch({ type: \"set_loading_older\", loading: false });",
		tests: ["test/paint-actions.test.ts"],
	},
	{
		name: "an older page is prepended even when it reaches no further back",
		file: "web/src/state/reducer.ts",
		find: "if (action.oldestOffset >= state.oldestOffset) return state;",
		replace: "if (action.oldestOffset > state.oldestOffset) return state;",
		tests: ["test/turn-numbering.test.ts", "test/reducer.test.ts"],
	},
	{
		name: "the read memo serves a file it has not noticed changing",
		file: "server/sessions/read-cache.ts",
		find: "if (hit !== undefined && hit.stamp === stamp) {",
		replace: "if (hit !== undefined) {",
		tests: ["test/read-cache.test.ts"],
	},
	{
		name: "the pool stops a process that is mid-turn",
		file: "server/session-pool.ts",
		find: "entry.sessionFile !== keep && !entry.busy",
		replace: "entry.sessionFile !== keep",
		tests: ["test/session-pool.test.ts"],
	},
	{
		name: "a past turn folds its answer away with the work",
		file: "web/src/features/stream/rows.ts",
		find: "const cut = answer > 0 ? answer : Math.max(rows.length - 2, 0);",
		replace: "const cut = rows.length;",
		tests: ["test/turn-delivery.test.ts"],
	},
	{
		name: "the step cluster keeps four steps instead of five",
		file: "web/src/features/stream/rows.ts",
		find: "export const CLUSTER_KEEP = 5;",
		replace: "export const CLUSTER_KEEP = 4;",
		tests: ["test/step-cluster.test.ts"],
	},
	{
		name: "the turn ceiling is lifted to a hundred",
		file: "server/sessions/page.ts",
		find: "export const MAX_PAGE_TURNS = 20;",
		replace: "export const MAX_PAGE_TURNS = 100;",
		tests: ["test/messages-page.test.ts"],
	},
	{
		name: "an idle process is reclaimed after two hours",
		file: "server/session-pool.ts",
		find: "const DEFAULT_IDLE_TTL_MS = 60 * 60 * 1000;",
		replace: "const DEFAULT_IDLE_TTL_MS = 120 * 60 * 1000;",
		tests: ["test/session-pool.test.ts"],
	},
	{
		name: "the waiting row forgets that a turn is running",
		file: "web/src/features/stream/turnFacts.ts",
		find: "return input.pending || (input.running && input.activeTurnId === null);",
		replace: "return input.pending;",
		tests: ["test/turn-facts.test.ts", "test/reducer.test.ts"],
	},
	{
		name: "a repaint leaves the live turn closed",
		file: "web/src/state/reducer.ts",
		find: "\tif (live !== undefined) live.status = \"streaming\";",
		replace: "",
		tests: ["test/reducer.test.ts"],
	},
	{
		name: "every token opens a new paragraph",
		file: "web/src/state/turns.ts",
		find: "\tif (tail?.kind === \"markdown\") {",
		replace: "\tif (false && tail?.kind === \"markdown\") {",
		tests: ["test/reducer.test.ts"],
	},
	{
		name: "an unknown setting is silently ignored",
		file: "server/settings.ts",
		find: "if (descriptor === undefined) throw HttpError.badRequest(`unknown setting: ${field}`);",
		replace: "if (descriptor === undefined) continue;",
		tests: ["test/settings.test.ts"],
	},
];

const args = process.argv.slice(2);
const list = args.includes("--list");
const filters = args.filter((argument) => !argument.startsWith("--"));
const selected = filters.length === 0 ? PROBES : PROBES.filter((probe) => filters.some((filter) => probe.name.includes(filter)));

if (selected.length === 0) {
	console.error(`no probe matches ${filters.join(", ")}`);
	process.exit(2);
}
if (list) {
	for (const probe of selected) console.log(`${probe.file}  ${probe.name}`);
	process.exit(0);
}

const dirty = execFileSync("git", ["status", "--porcelain"], { cwd: root, encoding: "utf8" });
if (dirty.trim().length > 0) {
	console.error("refusing to run on a dirty tree: this script edits source files and restores them by rewriting them.");
	process.exit(2);
}

/** Applies one probe, runs its tests, and always puts the file back. */
function probe(entry) {
	const path = join(root, entry.file);
	const original = readFileSync(path, "utf8");
	const hits = original.split(entry.find).length - 1;
	// A pattern that is not there is a stale probe, not a passing one: say so loudly.
	if (hits !== 1) {
		return { ...entry, verdict: "STALE", detail: `${hits} matches` };
	}
	const started = Date.now();
	try {
		writeFileSync(path, original.replace(entry.find, entry.replace));
		const run = spawnSync("npx", ["vitest", "run", ...entry.tests], {
			cwd: root,
			encoding: "utf8",
			timeout: 180_000,
		});
		const ms = `${Date.now() - started}ms`;
		if (run.error !== undefined) return { ...entry, verdict: "ERROR", detail: `${run.error.message}` };
		// A green named run is only a hole if the *whole* suite is green too: a probe whose
		// `tests` list names the wrong file reports SURVIVED for a line the suite does catch, and
		// a table that lies about its own coverage is worse than a short one. Survivors are rare,
		// so the extra run costs nothing in the common case.
		if (run.status === 0) {
			const all = spawnSync("npx", ["vitest", "run"], { cwd: root, encoding: "utf8", timeout: 600_000 });
			if (all.status === 1) return { ...entry, verdict: "MISFILED", detail: `${ms} — another test file catches it` };
			if (all.status !== 0) return { ...entry, verdict: "ERROR", detail: `the full suite exited ${all.status ?? all.signal}` };
			return { ...entry, verdict: "SURVIVED", detail: ms };
		}
		// Vitest's own "nothing to run" exit: the test file this probe names is gone.
		if (`${run.stdout}${run.stderr}`.includes("No test files found")) {
			return { ...entry, verdict: "ERROR", detail: "the test file named here does not exist" };
		}
		// 1 is a failed test run. Anything else is the runner itself failing, which proves nothing.
		if (run.status !== 1) return { ...entry, verdict: "ERROR", detail: `vitest exited ${run.status ?? run.signal}` };
		return { ...entry, verdict: "KILLED", detail: ms };
	} finally {
		writeFileSync(path, original);
	}
}

const results = [];
for (const entry of selected) {
	const result = probe(entry);
	results.push(result);
	console.log(`${result.verdict.padEnd(9)} ${result.name}  (${result.detail})`);
}

const survived = results.filter((result) => result.verdict !== "KILLED");
console.log(`\n${results.length - survived.length}/${results.length} probes caught.`);
if (survived.length > 0) {
	console.error("not caught:");
	for (const result of survived) console.error(`  ${result.verdict}  ${result.file}  ${result.name}`);
	process.exit(1);
}
