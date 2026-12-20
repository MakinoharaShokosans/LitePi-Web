# Architecture

Two programs and a contract. A Node bridge (`server/`) owns one `pi --mode rpc` child process
per conversation and turns it into HTTP + SSE. A React console (`web/src/`) paints that
surface. Both read the JSON shapes they exchange from `shared/`. The bridge does not import
pi's modules and the console does not import the bridge, so either half can be replaced
without the other one agreeing to it — the type file is the meeting point.

## The three layers, and the one-way rule

```text
shared/                 the contract: the JSON that crosses a process boundary, and the
                        numbers both halves enforce
   ^            ^
   |            |
server/      web/src/   the bridge and the console; neither knows the other
```

- `shared/` is the wire contract: the shapes, split by subject under `shared/types/` and named
  one type at a time by `shared/types.ts`, plus `shared/constants.ts` for the sizes both halves
  enforce. It imports nothing of ours. The six domain modules are type-only — they hold no
  runtime values, so a shape cannot quietly become behaviour — and the one module that does
  hold values holds nothing but numbers: a page of turns, a window of turns, the images and the
  files one prompt may carry. A cap the bridge refuses past and the cap the composer stops
  offering at are the same number, so they are written down once.
- `server/` is the bridge. It imports `shared/` and its own modules, never `web/`.
- `web/src/` is the console. It imports `shared/` through `web/src/api/` — `types.ts` for the
  shapes, `constants.ts` for the numbers — and its own modules, never `server/`.
- A business feature under `web/src/features/<name>/` may import `api`, `state`,
  `primitives`, `tokens` and `shared`. It may not import another feature. The one excused
  edge is `settings -> providers`: the settings dialog hosts the provider editor, and a second
  editor would drift from the first.
- State modules that must render nothing — `web/src/state/transcript/reducer.ts`, `events.ts`, `turns.ts`,
  `types.ts`, `queue.ts`, `wire.ts`, `labels.ts` — may not import React. That is what lets a
  test drive the whole transcript without a renderer.

All of this is enforced, not documented etiquette: `node scripts/check-boundaries.mjs` walks
every `.ts`/`.tsx` file under `server`, `shared` and `web/src`, resolves each relative import
and fails the build on a violation. `pnpm run check` runs it together with `tsc --noEmit` and
the provider-catalog freshness check. A rule that is not in that script is only a habit.

The same script carries the file-size ratchet: a module past **500 lines** is refused, past
**400** is reported. Files that were already past 500 when the budget was written are listed
with their size at that moment; they may shrink but not grow, and an entry that no longer
needs its excuse is reported so it can be deleted. The point is that a refactor cannot grow
back a file it just split.

What lives where, in the terms the check uses:

| directory | holds | may import |
| --- | --- | --- |
| `shared/types/` + `shared/types.ts` + `shared/constants.ts` | the contract: shapes split by subject and named by a barrel, and the numbers both halves enforce | nothing of ours |
| `server/` | the entry (`main.ts`): config, startup checks, the pool, the listener — assembly and lifecycle, no HTTP | `shared/` |
| `server/http/` | the request chain (`handle-request.ts`), the route table (`router.ts`), the login endpoints, the session cookie, the request guard, static files, the two error shapes | `server/`, `shared/` |
| `server/runtime/` | the pi child process and the pool that keeps one per session file | `shared/` |
| `server/workspace/` | what the console reads about a workspace: the file listing, the directory browse, a turn's diff | `server/`, `shared/` |
| `server/pi/` | pi's own files, read or written the documented shape: `settings.json`, the provider table, skills, MCP servers, project config | `shared/` |
| `server/providers/` | the panel's view of a provider, and the one write path into `models.json` and `auth.json` | `server/`, `shared/` |
| `server/sessions/` | pi's session files on disk: discovery, one transcript, a page of it, the writes | `shared/` |
| `server/preflight/` | the startup check, concern per file; `cli.ts` is what `newstart` runs | `server/`, `shared/` |
| `server/api/` | one handler module per domain, re-exported by `server/http/routes.ts` | `server/`, `shared/` |
| `web/src/api/` | `client.ts`, `types.ts` and `constants.ts` at the root — the one door, the contract view and the contract's numbers; `transport/` is the real bridge, `mock/` is the demo that stands in for it | `shared/` |
| `web/src/state/` | `console-store.tsx` at the root; `store/` the command table, `transcript/` the reducer and the wire conversion, `model/` the state shape and the browser's memory | `api/`, `shared/` |
| `web/src/features/` | one directory per screen or panel, with its own CSS module beside the component that imports it. `stream/` splits into `turn/`, `entry/`, `composer/`, `empty/`; `sidebar/` into `tree/`, `dialogs/`, `chrome/`; `settings/` into `panes/` | `api/`, `state/`, `primitives/`, `tokens/`, `shared/` |
| `web/src/primitives/` | `index.ts` and `SvgIcon.tsx` at the root; `overlay/` (modal, tips, dropdown, focus trap), `forms/` (combobox, save, copy), `surface/` (canvas, scrollbar, empty hint), `icons/` (glyph tables, morph icons) | `react`, its own CSS modules, tokens by variable |
| `web/src/tokens/` | the design tokens and the global resets | nothing |
| `test/` | by what a test is about: `bridge/` (a `server/` unit), `console/` (a `web/` unit that renders nothing), `views/` (a jsdom render), `contract/` (a guard on the repo itself), `integration/` (spans the two, or spawns a process) | the sources it tests |

## The bridge (`server/`)

**pi is the source of truth.** The bridge holds no conversation state: the conversation, the
run state, the context window and the spend belong to the pi process for that session.
`server/api/<domain>.ts` handlers translate one console request into pi RPC commands and
return the JSON body the browser expects; `server/http/routes.ts` re-exports them so a caller has
one specifier, and `server/http/router.ts` pairs each path with one of them.

**The transport is JSON lines on stdio.** `server/runtime/pi-process.ts` writes one JSON command per
line (`{"id": ..., "type": ...}`), correlates the answer by `id`, and forwards every other
line on stdout as a session event. Nothing in `server/` reads pi's internals.

**The unit of attachment is the session file, not the directory.** `server/runtime/session-pool.ts`
keeps one child per session file. pi has one active session per process and switching would
abort the outgoing turn, so a browser binds to a session: opening another conversation only
changes which process a view talks to, and a turn in the session you left keeps running. An
idle child is stopped after an hour (sweep every five minutes), which loses nothing — the next
`open` starts pi with `--session <file>` and pi reads the conversation back from disk.

**A paint paints; it does not start pi.** `POST /api/session/open` is what spawns a child (about
half a second: node, pi's boot, its MCP servers), and nothing that only *paints* a conversation
calls it — not the first load, not a login or a retry, not a project switch, not a delete. pi
starts on the click that asks a conversation to work: its row in the rail, `＋`/`Ctrl+N`, or a
prompt on a session that is still only on disk (the bridge opens it server-side). The payload
carries the conversation, the model and thinking lists, the command templates and the paging, so
the page is complete without a process: it reads `未启动` on arrival, and the model picker draws
once pi is up. It also keeps the read cache warm — pi rewrites the session file when it starts,
and a load that spawned a process invalidated the cache and made the *next* load re-read a whole
transcript (0.4 s on a 40 MB session). A project switch painting instead of spawning is the same
rule seen from the rail: switching workspaces is asking what a conversation says, not asking it
to work, and a process per glance at a project is a pool that reaps and respawns all day.

**The workspace registry is a file the bridge owns.** `<agentDir>/litepi-web/workspaces.json`
holds which directories are in the sidebar, which was last active, and which session each
directory painted last. `server/store.ts` parses and writes it atomically; a missing or
malformed file is a clean start, not an error.

**The credential vault is write-only.** pi's credentials live in `auth.json` in the agent
directory, and provider keys may also sit in `models.json`; both are edited through
`server/providers/index.ts`, written owner-only (`0600`) by tmp-file-and-rename. A key travels one
way. What comes back to the browser is *where* a credential comes from (`CredentialSource`:
`config`, `auth`, `env` or `null`), the *names* of the environment variables pi would read, and
header *names* — never a value. A save without a key keeps the stored one, which is why an
empty field means "unchanged", not "erase".

**The startup check runs before the bridge listens.** `server/preflight/index.ts` (concerns split
under `server/preflight/`) checks the Node version, the `pi` binary and its `--version`, the
agent directory and its `sessions/`, the syntax of the five files pi reads at startup, the
built UI, the free disk space, the cookie secret, and the projects the console remembers. The
terminal gets the warnings and errors; the whole report is `GET /api/preflight`, `?refresh=1`
re-runs it, and `litepi-web doctor` runs the same check report-only from the launcher. It is
read-only except for the changes it reports: a prune moves session files to
`<agentDir>/litepi-web/trash/<stamp>/` instead of deleting them, and a corrupt state file is
set aside with a suffix rather than overwritten.

**The surface is a route table and one event stream.** `server/http/router.ts` holds a `routes`
table of `{ method, path, handle }` rows, and `server/http/handle-request.ts` is the chain that
reaches it: origin check, the four login endpoints, the cookie gate, then the matched handler.
A request names the workspace it acts on as `?cwd=` on a GET
or `cwd` in the JSON body on a POST, and the session it paints in the `X-Pi-Session` header;
`server/api/context.ts` hands the handler the resolved pair. Bodies are JSON, capped, and
validated at the boundary before any domain rule runs. Status discipline is part of the
contract: what the bridge cannot use is 4xx, what the pi process failed at is 502, and a
request that is already invalid must fail without touching the pool. `GET /api/events` is the
only stream: one SSE response per tab, every frame broadcast to all of them and tagged with its
`workspace` and `session`, so two tabs painting the same session cannot drift and a tab folds
only what it owns.

Two smaller rules hold the surface honest. Nothing in a read path spawns pi — starting a
process is a user action, and `GET /api/bootstrap` must answer for a machine that has never
run one. And `/api/health` describes nothing, because it is reachable without a password.

## The console (`web/src/`)

React 19, no router, no state library, four runtime dependencies (`react`, `react-dom`,
`marked`, `dompurify`). Screens are chosen by state, not by URL.

**One state tree, one reducer, one provider.** `web/src/state/model/types.ts` declares
`ConsoleState`, the `Action` union and `initialState`; `reducer.ts` is the pure
`consoleReducer(state, action)`; `console-store.tsx` is the single context provider, a
`useReducer` over that reducer plus the command object, read through `useConsole()`. Everything
else in `state/` is a helper with one job:

| module | job |
| --- | --- |
| `wire.ts` | **the only place a bridge payload becomes a timeline** |
| `events.ts` | pi's live frames as reducer transitions |
| `turns.ts` | pure edits to one turn (open, append, close, flag) |
| `actions.ts` | the commands that talk to the bridge |
| `effects.ts` | the frame batcher and the sync effects (first paint, subscription, reconnect) |
| `event-batch.ts`, `queue.ts`, `labels.ts`, `tool-view.ts` | small pure helpers |

**`wire.ts` is the boundary, and it is one-way.** History arrives as pi's messages and leaves
as `Turn`s holding `TimelineEntry` items (`web/src/api/types.ts`). Live frames take the other
door, `events.ts`, and land in the same shapes. A component reads `Turn` and `TimelineEntry`
and nothing above them: no feature imports a pi event type, and no component reassembles a
tool card from raw JSON. If a component needs a field the view model does not have, the field
belongs in `wire.ts` (history) or `events.ts` (live), not in the component.

**Where a new action belongs:**

- The state shape, the `Action` member and the initial value: `web/src/state/model/types.ts`.
- A pure transition of existing fields: a `case` in `web/src/state/transcript/reducer.ts`.
- A transition that edits a turn or a tool card: a helper in `web/src/state/transcript/turns.ts`, called
  from `reducer.ts` or `events.ts`.
- A new live frame: a `case` in `web/src/state/transcript/events.ts`.
- A command that calls the bridge: a method in `web/src/state/store/actions.ts`, plus its signature
  on `ConsoleActions` in `console-store.tsx`.
- A subscription, a timer, a storage write: `web/src/state/store/effects.ts`.
- Anything that renders: `web/src/features/<feature>/`. Never in `state/`.

**The transport is interchangeable.** `web/src/api/client.ts` names the client's surface and
builds the singleton; `api/bridge.ts` is the HTTP/SSE core, `api/bridge-requests.ts` declares the
40 request methods once as an interface and builds them from the core, and
`api/transport/adaptive-client.ts` is the wrapper that probes the bridge on the first call. When no bridge answers, it loads the
demo transport (`web/src/api/mock/transport.ts`) **on demand**, as a separate chunk: a tab that
reaches a real bridge must not download a scripted session. Once a tab has talked to a real
bridge it never falls back to the demo, because a transcript that mixes real turns with
scripted ones is worse than a visible link error. A 401 counts as "the bridge is there" and
goes to the login screen instead of the demo.

## How a change travels

A user presses send. The command in `actions.ts` posts to the bridge, which sends a `prompt`
command to that session's pi child. pi answers with frames; `main.ts` broadcasts each one on
`/api/events` tagged with its `workspace` and `session`, and `effects.ts` drops every frame
that is not the painted session (another session's `agent_start`/`agent_settled` only feed its
sidebar dot). What survives goes through the frame batcher into the reducer, one dispatch per
animation frame, and the reducer moves `ConsoleState`. Components re-render from that state:
no component calls the bridge to find out what is on screen, and no component holds a copy of
a conversation.

| stage | where | what changes hands |
| --- | --- | --- |
| payload | `shared/types.ts` (from `shared/types/*.ts`) | JSON with optional fields everywhere; **untrusted** |
| view model | `web/src/state/transcript/wire.ts` (history) / `events.ts` (live) | `Turn`, `TimelineEntry` |
| state | `web/src/state/transcript/reducer.ts` | the next `ConsoleState` |
| paint | `web/src/features/**` | props read from `useConsole().state` |

Nothing skips a stage. A payload that reaches a component unfiltered is a bug even when it
renders, and a helper that mutates state in place breaks the reason the reducer is testable.

## Where to add

**A new API endpoint.** Handler in `server/api/<domain>.ts` (a new file if it is a new
domain, re-exported by `server/http/routes.ts`), the route row in the `routes` table in
`server/http/router.ts`, the method on `ConsoleApi` in `web/src/api/client.ts`, the same method on the
demo transport in `web/src/api/mock/transport.ts` (the `ForwardedMember` type fails the build
if you forget it), the command in `web/src/state/store/actions.ts`, and the request/response types in
the matching `shared/types/*.ts` file named by the barrel.

**A new event kind.** The frame shape in `shared/types/events.ts` (as a member of `PiEvent` if
pi sends it, `BridgeEvent` if the bridge does), its export from `shared/types.ts` if it needs a
name of its own, and one `case` in the `applyEvent` switch in `web/src/state/transcript/events.ts`. A
bridge frame that other tabs must see also needs its broadcast in `server/main.ts` and a branch
in the subscription in `web/src/state/store/effects.ts`.

**A new settings pane.** A component under `web/src/features/settings/`, one row in the
`SECTIONS` table in `web/src/features/settings/SettingsDialog.tsx` (id, label, icon, code), and
the save path the pane actually has — see ADR 0004. A pane that writes a file gets its own save
control and says when the change lands; a pane that switches a live session gets no save
button at all.

**A new provider field.** The leaf in `shared/types/settings.ts` (`ProviderInput`,
`ProviderView`, or a model/override input), the wire validation in
`server/api/providers.ts`, the file rule in `server/providers/index.ts`, the draft field and its
`toInput` mapping in `web/src/features/providers/draft.ts`, and the control in
`web/src/features/providers/ProviderEditor.tsx`. Fields that hold secrets get the vault rule:
write-only, and an empty box means "keep what is stored".

## Invariants worth breaking a build over

1. **Keys travel one way.** A credential is written by the bridge and never returned by it.
   Only its source, its variable names and its header names come back.
2. **The browser never joins a path.** A listing, a parent and a root all arrive from the
   bridge already built with the bridge host's separator; the browser uses them verbatim. See
   ADR 0005.
3. **Every text tier clears AA.** `--ink-primary`, `--ink-secondary`, `--ink-muted` and
   `--ink-hint` hold at least 4.5:1 on paper, panel and recessed surfaces in both themes.
   `--ink-faint` deliberately does **not**: it is a decoration colour (hairlines, dots,
   disabled knobs), and the test fails if it is lifted to AA so it cannot drift back into
   labels. The composer and the rail keep their own warm ramp, and one step of it — `--ink-mist`,
   the footnote voice of both: the kicker, the keys, a menu's provider tag, a row's timestamp —
   sits at 2.5:1 on purpose, so that a label is quieter than the thing it labels. `--accent` is decoration at
   3.2:1 (a bead, a halo, a rim) and never sets a word.
4. **Every type size is a whole pixel.** Five steps plus one display size, all integers.
   Fractional sizes put glyph stems between pixels, which is what "jagged" looks like.
5. **A feature may not import a feature.** Shared UI goes to `primitives/`, shared logic to
   `state/`, and the check refuses the edge.
6. **The demo transport loads on demand.** It is a separate chunk behind a dynamic import; a
   page that reaches a bridge never pays for it.
7. **A CSS module animates only keyframes it declares.** The build rewrites an `animation`
   name inside a module into a hashed, scoped name; pointing one at a keyframe in
   `tokens/global.css` therefore animates nothing at all, silently. Shared motion lives in
   `global.css` as an `.anim-*` utility — spin, pulse, entrance — applied next to the module's
   own class, and `test/contract/animations.test.ts` refuses the other arrangement. The same test refuses
   a module that loops (`infinite`) without its own `prefers-reduced-motion` block: the global
   rule collapses every duration to 1ms, which turns a loop into a strobe.
8. **The file is the archive; a running process is the truth.** A session with a process is
   painted from its own `get_messages`, which holds the assistant message being written — the
   session file does not have it until `message_end`. So switching away and back shows what
   arrived in between, and the repaint marks that last turn `streaming` with `activeTurnId`
   pointing at it. Reading the file instead drew a finished turn plus "正在准备这一轮…" over a
   run that had never stopped.

9. **A fold marker is not a turn.** A compaction that runs with no turn on screen adds a seam
   row to hold the boundary, and that row carries the page's offset instead of a number of its
   own (invariant 23 puts every other fold inside the turn it interrupted): a resumed conversation whose page starts at turn 26 must open its next turn as `#27`
   even when a `/compact` got there first. The probably-wrong `#1` relabelled the session from
   the top, and two rows then claimed the same number. It gets no node on the rail either: a
   node is a labelled jump target, and this row has no label to give it.

10. **A page boundary is not a turn.** A turn number counts questions, so it cannot be read
    off how many turns a page happened to open: a page that starts mid-turn opens one synthetic
    continuation before it reaches a user message, and counting that shifted every number in the
    page by one. The bridge no longer cuts mid-turn (invariant 22), so this is now the guard for
    a file that itself begins inside one, not the ordinary path. The offset plus the questions the page actually holds is the number; a head
    that continues the turn the older page ended is *joined* to it rather than drawn again — the
    two halves share a number by construction, and the head keeps its id because a live run may
    still be writing into it.
11. **One fold per scale, and it is the turn.** There is no card that hides the turns behind
    the newest three: each past turn already draws as three rows, so hiding it hides three
    rows and costs a click. The whole-turn fold went when this one arrived.
12. **A session file is read once per stamp.** Its `mtime` and `size` are the whole key: pi
    appends while a turn runs, so the stamp changes on every write and a cached parse cannot
    be stale. Paging a 34 MB conversation used to cost a full parse and a full copy of its
    messages per page; it now costs one parse and 0 ms per page after it. Three transcripts
    are held, because each is the size of the file behind it.
13. **Six processes, and a turn is never a candidate.** Every live session is a full pi at
    200–450 MB, so the pool stops the least recently used *idle* one past six. A busy process
    is left alone even when that means exceeding the limit: a stopped process costs a restart,
    a killed turn costs work.
14. **A page is for one conversation, and it must reach further back.** A load in flight
    carries the session it was asked for: if the reader switched, the answer is dropped rather
    than pasted in front of another conversation's turns. A page that starts no earlier than
    the one already painted adds nothing, so it is ignored. And a failed load releases the
    button — the flag that says 载入中… is the button's whole state, so it is cleared in a
    `finally`, not on the success path.
15. **An extension's output is three kinds of thing, and each has its own home.** A dialog
    needs an answer and goes in the modal queue (`state.extensions`); a notification is an
    event, so it lands in `state.notices`, folds repeats into a count, keeps at most four rows
    and lets an info row go before a warning; a decoration — `setStatus`, `setWidget`,
    `setTitle`, `set_editor_text` — owns a **key** and stays until the extension clears it,
    which is why it lives in `state.extensionStatus` / `extensionWidgets` / `extensionTitle` /
    `draft` rather than in any queue. `custom` is not adapted, and cannot be: pi's own RPC
    mode answers it with `undefined`, so the fallback has to be the extension's.
16. **A dialog expires on pi's clock, and a toast never hides one.** A request carrying a
    `timeout` is resolved by pi itself with its default value, and pi writes nothing back — so
    the console drops the dialog after the same interval instead of holding a modal over a turn
    that has moved on. And because a turn blocked on `confirm` looks exactly like a frozen turn,
    a dialog outranks a queued notification: the toast keeps its place and returns after the
    answer. Both rules live in `web/src/features/extension/queue.ts`, away from the component
    that draws them.
17. **Three tools get drawn, and their summary row is the point.** `subagent`, `web_search`
    and `lens_diagnostics` are the tools the installed extensions add, so their arguments have
    a structured view (`ToolArgumentView`) and a summary derived from it — a folded card shows
    only that line, and `{"agent": "reviewer", "task": "只读审查…"}` is not a line a reader can
    use. Every other tool keeps its JSON.
18. **A finished turn is read for what it delivered.** Question, one line of work, answer: the
    newest turn keeps its work in the open because it is the one being watched, and every older
    one folds its road. A turn with no answer yet is not a delivered turn, so it keeps its last
    two rows instead of folding to nothing.

20. **A paint starts nothing; a click on a conversation does.** The payload paints a conversation
    the console can read without a process: the file, its turns, the model and thinking lists,
    the command templates, the paging. Only the click that asks a conversation to *work* starts
    one — its row in the rail, `＋`/`Ctrl+N`, or a prompt sent to a session that is only on disk.
    A first load, a login, a retry, a project switch and a delete are paints, and a delete paints
    no successor at all: the conversation on screen is gone, and choosing its replacement is the
    operator's click, not a process the console starts for a conversation nobody chose.
    This is the console's half of #8: the file is enough to read, and the process is only what a
    click asks for.
21. **The entrance covers a console that has nothing true to say yet.** Before the first
    payload the shell can only draw the absence of an answer — `LINK LOST` and an empty sidebar
    over a bridge that had not replied — so a frame stands in front of it and says what it is
    waiting for: who is answering, and whether the last conversation is in hand. The transcript
    rides inside that same payload, so the second line is not a second request. It lifts when the
    payload has landed *and* a floor has passed (a fast local bridge would otherwise show an
    entrance that is over before it drew) — never on a timer, because a console that is still
    connecting has nothing to show but a shell waiting for data, and the entrance is the honest
    screen until the data is there. Two lines turning to 已连接 / 已就绪 and a 300 ms hand-over are
    the success signal; a bridge-less wait ends because the demo probe settles (a payload of its
    own), and a request that is accepted and never answered ends on the reader's click, offered
    after twelve seconds as 仍在等待回应 · 直接进入. It is
    painted *over* the shell rather than instead of it, and the shell is `inert` meanwhile: a Tab
    stop behind an opaque frame is a control nobody can see.

20. **A console that has not heard an answer has not lost a link.** `connecting` is its own
    state, drawn as 正在连接 after two seconds and never as "连接断开了": the entrance frame covers
    the first moments and nothing truthful can be said before the first payload. The transport
    behind it is not chosen on one refusal either — a tab opened by the launcher lands before the
    server listens, so the probe keeps trying for four seconds before it
    settles for the demo, and the event stream is attached only after the choice is made (an
    `EventSource` opened at a bridge that was never found reports a lost link on a console that
    asked nothing).

21. **An answer belongs to the conversation that asked for it.** A switch does not cancel a
    request in flight, so every paint and every command carries the session it was asked for and
    drops its answer if that is no longer the session on screen: a slow cold start must not paint
    over a later click, a page must not land in front of another conversation, and a send's
    undelivered timer or its failure must not clear the *next* session's pending flag or write its
    text into the composer. Reading the live cell at call time is what makes the comparison
    possible; a closure would compare against a render that has already been replaced.

22. **A page is whole top-level turns, five of them.** The unit a reader loads is the turn the
    operator's message opened — their question, everything the agent did about it, its running
    commentary and its answer — not a number of messages. Paging by message count measured
    nothing: on a tool-heavy conversation a hundred messages is one turn's work with the middle
    cut out, and the 40 MB session in this repository drew *less than its last turn* while the
    console claimed to be showing a page of it. `pageStart` therefore walks back to the fifth
    user message from the end (or the first message when there are fewer, which is also what a
    new conversation gets), and both the bootstrap and `/api/messages` cut there, so every page
    begins on a question and prepending one cannot produce half a turn or a second number for
    it. `turns` overrides the count for a caller that wants more, clamped to twenty; the ceiling
    is what stops one pathological turn from being asked for five times over.

23. **A fold is a position, and the transcript is a queue.** A compaction is not a footnote
    about the session, it is a place in it: `pi` wrote the entry between two messages, so the
    record carries `offset` — how many message entries came before it — and the seam is drawn
    *there*, between the step before it and the step after. Drawn from a timestamp it landed
    wherever the clock happened to agree with a turn's start; hoisted above the page with the
    session's other folds it said "something was folded, somewhere" and hid which stretch of work
    went. The line has two states: `压缩中` with a spinner while `pi` folds (the one loop on the
    transcript, and it stops under reduced motion), then `压缩完毕 · 41.2k → 9.8k tokens ·
    点击查看` with the summary one click away. Folding an old turn down to its delivery keeps
    every seam standing: a fold is not work, and the row that says how much work it took must not
    swallow the row that says where the context was replaced. The window itself is a queue of
    five top-level turns — a sixth pushes the oldest out, paging back is the reader asking for
    more and is left alone, and the next turn closes the window again, which is what "the newest
    five" means.

24. **A paint pages the entry log, never the live message list.** `get_messages` is what `pi`
    holds *now*, and a fold shrinks it: after the twentieth compaction the 40 MB session in this
    repository answered with 73 messages and 2 questions, so the page cut inside a turn, the
    leading work had no question to sit under, and the numbering restarted at `#1` while the turn
    before it was on screen. The entry log is the history a fold does not delete — 7384 messages
    and 96 questions, in the order they were written — so the live paint pages that, exactly as
    the stopped paint pages the file, and both now draw the same five turns with the same numbers.
    `get_messages` is still asked, for the one thing the log cannot hold: the answer still
    arriving, which `pi` writes when it ends. A prompt of pictures alone is drawn as `[2 张图片]`
    rather than an empty question row, and a user message that says nothing and attaches nothing
    opens no turn at all — a page whose turns are numbered by question cannot afford to count one
    that was never asked.

## Testing map

The suite is the reason a change this size is safe to make: `pnpm test` (vitest, Node for the
bridge and jsdom for the pieces that need a DOM). A behaviour change without a test that fails
before it is a bug waiting to come back, so the map below is also the answer to "where does my
test go". Which file holds which invariant:

| test | holds |
| --- | --- |
| `test/console/boot-phase.test.ts` | what the entrance is allowed to say before the payload, the floor it lifts on, and that nothing but a payload lifts it |
| `test/console/extension-slots.test.ts` | what an extension's `notify`, `setStatus`, `setWidget`, `setTitle` and `set_editor_text` do to the console's state |
| `test/console/extension-queue.test.ts` | which extension request is drawn next, and when a dialog gives up on pi's clock |
| `test/console/paint-actions.test.ts` | what a click that leaves a conversation does with it: an empty one is deleted, a busy one is kept, and a slow answer to a click the reader has already replaced is dropped |
| `test/bridge/messages-page.test.ts` | the route in front of the paging arithmetic: what an omitted `before` means, what is clamped, what is a 400 |
| `test/bridge/auth.test.ts` | the password gate: constant-time compare, the cookie and its rotation, the wildcard refusal, and the five-failure throttle |
| `test/bridge/static.test.ts` | where a static request lands, including the malformed escape that used to reach the handler's catch |
| `test/bridge/read-cache.test.ts` | the memo both readers of a session file go through: the stamp that makes reuse safe while pi is writing, the failed read that is not remembered, and which entry leaves first |
| `test/console/reducer.test.ts` | the transitions a user cannot redo: a streaming turn, a tool card that opens and closes, a run that ends the way it ended, per-session flags |
| `test/console/wire.test.ts` | rebuilding a transcript from stored messages — the path every bootstrap and every session switch takes |
| `test/bridge/sessions.test.ts` | discovery and paging off disk: the summary cache, page boundaries, and the fence that keeps a rename, fork or delete inside the session tree |
| `test/console/compaction-seams.test.ts` | where a seam is drawn, how many lines it takes, and that folding a turn never hides it (ADR 0001, ADR 0002) |
| `test/console/turn-window.test.ts` | the five-turn window: a sixth turn pushes the oldest out, a prepend does not, and the page edge follows the window |
| `test/views/turn-render.test.ts` | what a turn is actually drawn as: the fold between the steps it interrupted, the spinner that stops, the fold that survives folding, no question row on a continuation |
| `test/integration/paging-roundtrip.test.ts` | the server's page asked for with the offset the console holds, merged back through the reducer: every question once, numbered once, in order |
| `test/views/session-isolation.test.ts` | whose frames may change the transcript: another session lights its own dot, another workspace is ignored, and a repaint is asked for only when the link came back or the session went away |
| `test/contract/readme-claims.test.ts` | the two numbers the README calls checks: the test-file count and the longest source file |
| `test/console/step-cluster.test.ts` | the middle of a long run folding, and what may never fold (ADR 0003) |
| `test/console/turn-rail.test.ts` | which turns get a node, and that a fold marker gets none |
| `test/console/turn-facts.test.ts` | what number the next turn wears, and when the list must say a turn is starting |
| `test/contract/tokens-contrast.test.ts` | AA for every text tier, 3:1 for the focus ring, and `--ink-faint` staying below AA |
| `test/bridge/request-status.test.ts` | 4xx for what the bridge cannot use, 502 for what pi failed at; which validation happens before the pool is touched |
| `test/contract/shared-types-barrel.test.ts` | the barrel carries every contract type as its own module's declaration, and the six domain modules stay free of values |

The rest of `test/` pins one behaviour each: `fs-browse.test.ts` for the bridge-built listings
(including the Windows branch, driven from a Linux host), `directory-picker.test.ts` for the
browser narrowing a listing it already has, `save-button.test.ts` for which face one save
control shows, `providers-draft.test.ts` for the provider save rules, and so on.
