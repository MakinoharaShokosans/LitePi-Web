# Changelog

All notable changes are listed here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and this project uses
[semantic versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- **An entrance instead of a lie on first paint.** Every load began with a flash of `LINK LOST`
  and an empty sidebar — the console drawing the absence of an answer from a bridge that had not
  answered yet. A blueprint frame now covers the shell and names the two things it waits for
  (`BRIDGE`, `TRANSCRIPT`), lifts once the payload that carries the last conversation has landed,
  and fades onto a console that is already painted underneath. The shell keeps rendering behind
  it, `inert`, so its own entrance animations run while nothing hidden can take a Tab stop.

### Fixed

- **A live session was painted from the list a fold had already shrunk.** `get_messages` answers
  with what `pi` holds now, and a compaction cuts it: the session in this repository came back
  as 73 messages and 2 questions after twenty folds. The page was then cut inside a turn, so the
  work above had no question to sit under, the numbering restarted at `#1` next to a turn that
  was already on screen, and every row was a new row — which is why sending a message made the
  whole conversation above re-animate. The live paint now pages the entry log, which holds all
  7384 messages and 96 questions in the order they were written, so a refresh and a reload draw
  the same five turns with the same numbers. `get_messages` is still asked for the answer still
  arriving, which the log cannot hold yet.
- **A prompt of pictures alone was drawn as a turn with no question.** Pasted screenshots are a
  user message whose text is empty, so the turn opened with an empty question row and the work
  under it looked like it belonged to nothing. It now reads `[2 张图片]`, and a user message that
  says nothing and attaches nothing opens no turn at all.

### Changed

- **The rail is cut from the same material as the prompt.** The sidebar was the console's neutral
  grey column with 6px corners and boxed-in rows; it now sits on the composer's warm shelf — a wash
  at the top, one hairline at its edge, and a single elevation for the row you are actually
  reading. A project row is a section heading with a bead when the transcript is inside it; the
  open session is the one piece of porcelain in the tree, so the two never compete. Running is the
  accent ring, finished is a sage bead, failed stays red — the same three states, in the same
  colours, on both sides of the split.
- **Every control on the rail is a disc or a well.** The filter field and the sidebar's own dialog
  inputs are cut into the surface (`--well-bg` plus `--shadow-well`) and become porcelain with an
  accent rim when focused; its glyph buttons are 26px discs with no outline until the cursor finds
  them; the shortcut next to 设置 is a key cap, the same porcelain as the ones under the prompt; the
  directory chips in the picker are pills, and the one action that ends the dialog is the only
  filled capsule on it.
- **The row menus float like the composer's menus.** `--radius-menu`, `--popover-glass`,
  `--blur-pop` and `--shadow-popover` replace the 8px box with a 1px border; rows are 34px and step
  aside two pixels under the cursor; a destructive row keeps the failure red rather than borrowing
  the accent, and the menu arrives over 4px instead of popping.
- **The prompt is one card, in a gallery frame.** The field, the chips above it and the tools
  under it were three stacked boxes with a row of controls floating above them. They are now one
  sheet: a kicker above it (`LITEPI · ATELIER`, and `RESONANCE · 14` while a draft is open), the
  status band inside it, a hairline seam that fades in from both ends, the field, and the tool
  row. The band carries a bead, the turn in one headline with a serif italic under it, three mist
  bars keeping time, and a two-way pebble whose stone slides between 立即插入 and 等本轮结束.
- **The card is glass with a light in it.** Terracotta-tinted glass, 28px of blur, 30px corners,
  and a silhouette drawn entirely in white — a hairline along the top edge and a second ring all
  the way round. A 440px circle of morning light follows the cursor across it and appears on
  hover or focus; focus also lifts the card two pixels and turns that inner ring to the accent.
  The four layers are `--shadow-card-lift` and `--shadow-card-focus` in both themes.
- **Two hues, and the second one means "asleep".** Terracotta marks what is live or chosen; sage
  marks a console with nothing running — the same bead in a different colour, its halos slowed to
  a crawl, rather than a dimmer version of the first.
- **The menus are porcelain laid on the glass.** The capsules that open them have no border and
  no fill at rest (a word floating on the card), take the accent as a lift under the cursor, and
  become a piece of porcelain when open. The card they open is 24px, and its rows are 38px with a
  5.5px dot that lights only on the chosen one; a chosen row is white porcelain with its own top
  edge of light, not a tint. Rows arrive 22ms apart, the list caps at 326px and scrolls under a
  4px thumb, and a row under the cursor steps aside two pixels.
- **A menu row can say three more things than its label.** `HingeOption` gained `meta`, `mono`,
  `icon` and `meter`, so the model menu shows which provider a model comes from, the thinking menu
  shows a level as four bars before it is read as a word, and the reading mode shows one of three
  new glyphs (`foldClosed`, `foldOpen`, `foldHidden`).
- **The field grows with the draft.** The textarea set its own height from `rows` and wrapped
  wrong the moment a draft held CJK; it now measures its content up to a ceiling the stylesheet
  owns, and scrolls past it. Typing moves the placeholder aside, and the card's bead leans in for
  a moment afterwards.
- **A compaction is drawn where it happened, not stacked with the others.** The seam had no
  position of its own — only a timestamp — so a fold landed wherever the clock agreed with a
  turn's start, and every fold the session had ever made was hoisted above the page as one
  banner: `以上对话已压缩为摘要 ×6`. The record now carries the message index it sits at, and the
  line is drawn inside the turn whose work it interrupted, between the step before it and the
  step after. A fold the console watches happen is the same line in two states: `压缩中` with a
  spinner, then `压缩完毕 · 41.2k → 9.8k tokens · 点击查看` once the summary is in hand. Folding an
  old turn down to its delivery no longer swallows the seam — a fold is not work — and a turn of
  pure prose is no longer folded into a line claiming `本轮 0 步`.
- **The transcript is a queue of five turns.** A session left open all afternoon kept every turn
  it had ever been sent, all still in the DOM. A sixth turn now pushes the oldest out, so what is
  in memory is what a reader can reach without asking for more. Paging back is an explicit
  request and is left alone; the next turn closes the window again.
- **A page is five whole turns, not thirty messages.** The console paged a conversation by
  message count, and a message count is not a unit of anything here: one question can be a
  hundred messages of tool calls. Opening the 40 MB session in this repository therefore painted
  *less than its last turn* — the tail of one turn, drawn above a synthetic continuation — while
  calling itself a page. A page now begins on a question and runs to the next one, five of them
  (or the whole file when it holds fewer, which is what a new conversation gets), so a load shows
  the last five complete turns with their work and their answers. Both the bootstrap and
  `/api/messages` cut at that boundary, so scrolling up prepends five more whole turns and never
  splits one; `turns` replaces `limit` and is clamped at twenty. Measured on that session: five
  turns is 544 messages and 2.4 MB, 21 ms on a warm bridge, painted in 137 ms with no long task.
- **Loading the console no longer starts pi.** A load called `POST /api/session/open` before it
  painted, so every tab waited for a full pi boot — node, pi's startup, its MCP servers — before
  the transcript appeared: about 0.6 s locally and longer with servers to start. Nothing on the
  page needs that process: the payload already carries the conversation, the model and thinking
  menus, the commands and the paging, and every action that needs a process asks for one (a
  prompt, a model change, a new session, an explicit open). The console now paints the file and
  says `未启动`, which is true, until it is asked to do something. The load also stops
  invalidating the read cache: pi rewrites the session file when it starts, so a spawning load
  made the next load re-read the whole transcript — 0.4 s on a 40 MB session.
- **A project switch paints a conversation; only a click on one starts pi.** The lazy load above
  left two exceptions: activating a project called `POST /api/session/open` and waited for a boot
  before it painted the transcript, and so did the repaint after a login, a retry or a deleted
  project — the same half second the load had just stopped paying, on a screen that was already
  readable from disk. Both now paint like every other click that is not on a conversation. A
  delete stops choosing a successor too: it landed on whatever session the bridge listed first
  and started a process for it, so throwing away an empty conversation cost a boot in a
  conversation nobody picked. The project now stays open with nothing in it.
- **The idle screen lost its four buttons.** 继续上次会话, 新会话, 丢弃这个空会话 and 打开其它项目
  were the questions the rail already answers — ＋, `Ctrl+N`, the project rows, the session rows —
  asked from a card that could not say which project they applied to, and 继续上次会话 re-opened
  the conversation already on screen. What is left is the canvas, the workspace name, the three
  starters that only fill the draft, and one line of state. That line now distinguishes "this
  project has no conversation" from "nothing is open" — what a delete leaves — which the old
  empty-project copy stated as `这个项目还没有会话` when it was false.
- **The entrance is shorter, because it is now the only thing in the way.** Its floor is 380 ms
  rather than 520 and the hand-over 300 ms rather than 480, and the frame's own draw was tightened
  to about 320 ms so the floor still covers it. Measured against a warm local bridge: payload at
  3 ms, the readout says 已连接 / 已就绪 at about 110 ms, the console is clear at about 760 ms —
  where it used to be 1.1 s plus the pi boot in front of it.

- **The entrance waits for the link instead of for a timer.** A four-second ceiling used to lift
  the frame whether or not anything had arrived, so a slow bridge put the reader in front of a
  sidebar with no data in it at exactly the moment the animation finished — and nothing on screen
  said whether the connection had worked. The frame now lifts only on a payload: the two lines
  turn to 已连接 / 已就绪, that state is held for 480 ms where it can be read, and then it goes.
  A bridge-less tab still gets in, because the probe settling for the demo is a payload of its
  own; a request that is accepted and never answered gets a 仍在等待回应 · 直接进入 line after
  twelve seconds, because that is the one wait with no end and a frame that cannot finish should
  not be a trap.

- **The entrance is a title block now, not a wireframe.** Four construction hairlines hold it and
  four registered corner marks measure it; the name and a rule under it are the masthead; each line
  of the readout is a marker square, a Latin label, a dotted leader and a value one step larger than
  its label. A leader goes solid as its line is read, so the readout fills in rather than switching.
  The value column is wide enough for the longest one, so both leaders end at the same edge. On the
  frame's bottom edge one slot carries both meanings: while something is still coming a band of
  light travels along it, and when the reading is in, the travelling stops and a 2px rule is drawn
  across it once and stays — the frame is sealed, then let go.

### Fixed

- **The pool's teardown could fail on a directory it was still writing into.** The state file is
  written as a temporary file and renamed into place, so a write queued rather than awaited can
  land while the suite is removing that directory, leaving `rmdir` with `ENOTEMPTY` — seen once in
  CI on Node 24, never locally in 15 runs. The removal now retries, which is the removal's own
  answer to that race.

- **A console that was still starting said its link was down.** Two causes, one symptom: the
  page's initial connection state was `reconnecting` — the value the telemetry bar draws as
  "连接断开了，后台可能已退出" — and `subscribe()` attached the bridge's `EventSource` before the
  transport had been chosen, so the probe's own failure arrived as a stream error. A fresh tab
  now starts at `connecting`, says nothing for two seconds and then says 正在连接 bridge…
  instead of claiming a loss; the stream is attached only once the transport is decided.
- **One refused probe was enough to paint the demo over a bridge that was starting.** The
  launcher opens the tab and starts the server at the same time, so the first `/api/workspaces`
  can be refused on a console that was always going to connect; 111 ms later it had painted a
  scripted transcript and "未连接 bridge · 界面演示". The probe now keeps trying for four seconds —
  the entrance frame's own ceiling — before settling for the demo.
- **A read could start pi.** `GET /api/state` on a session with no process spawned one, so
  polling a stale tab, or opening one, cost 200–450 MB for a process nobody asked for. The read
  answers 409 "that session has no process" now, and a prompt that would have been refused
  (unknown `cwd`, missing file, too many images) is refused before the pool is touched. Two tabs
  opening the same cold session at once still start one process, not two.
- **An answer landed on the wrong conversation.** A send's undelivered timer and its failure
  both acted on whatever session was painted when they fired: a switch followed by a send let
  the first send's timer clear the second's pending flag, and a late failure marked the new
  conversation's turn as failed and put the old text in its composer. A cold session that took a
  second to start could paint over a warmer one clicked later. Every paint and command carries
  the session it was asked for and drops its answer if that is no longer the one on screen.
- **`/api/session/stop` left the console believing the process was alive.** The transcript went
  on offering model, reasoning and command calls into a process that no longer existed, and the
  start button refused to restart it. A stop now says `stopped`.
- **A page that opens on a fold marker joined the question to the marker.** `prepend_older` took
  the first row as the cut turn, which is the seam row when a compaction is older than everything
  on the page: the question landed on the fold and two rows carried the same number. The join
  looks past the marker, and the marker numbers itself from the page's offset.
- **A settled run inherited an older failure.** The sidebar dot was red after a successful retry
  because the check asked whether *any* turn had failed; it reads the turn that just settled.
- **Six readable values were painted in the decoration colour.** The entrance frame's two readout
  labels and its two waiting states, the background-session origin, the tool card's argument
  labels and the extension prompt's repeat count were `--ink-faint` — 1.8:1, the tier the
  contrast test asserts must stay below AA so it cannot be used for text.
- **Two fills referenced tokens that do not exist.** `--surface-raised` and `--surface-sunken` in
  a `background` shorthand invalidate the whole declaration, so the file chip above the composer
  and the composer's notice bar had been drawing no fill at all.
- **A menu a keyboard could not reach.** The sidebar row menu declared `role="menu"`, took no
  focus and returned none, so rename/stop/delete were reachable only by tabbing through the rest
  of the rail. It takes focus, walks its items with the arrow keys, Home and End, and hands focus
  back to the ⋯ button. Escape while renaming the session from the top bar also armed "abort the
  turn". Combobox and completion options selected on mousedown alone, which is nothing to a
  screen reader; the settings switch said "off" to a screen reader where the screen said 未告知;
  the error card's「换个模型重试」clicked a picker that is absent whenever no process runs.
- **A settings pane claimed nothing was configured while it was still reading.** The provider
  rail drew "还没有配置任何供应商" and a count of `0` until the first snapshot arrived.

- **A `/compact` on a paged conversation relabelled the session from the top.** The seam row a
  compaction leaves behind when no turn is on screen was created as turn `#1`, so the next
  prompt opened as `#2` in a session whose page starts at `#26`. The marker now carries the
  page's offset and the following turn keeps counting up. Reported by the subagent that
  audited turn numbering; it could not fix it because the file was outside its scope.
- **Extension output was one queue, and it was the wrong shape for all of it.** `notify`,
  `setStatus`, `setWidget`, `setTitle` and `set_editor_text` all arrived as dialogs, so a toast
  needed a click each, and the TUI's decorations were dropped outright. Notifications are now
  their own list — repeats fold into a count, four rows at most, warning/error outlive info,
  and an info row clears itself after five seconds — while a decoration owns a key: status
  chips in the telemetry bar, a widget panel in the drawer, the window title, the composer's
  draft.
- **The tool row for the plugins' tools was a wall of JSON.** `subagent`, `web_search` and
  `lens_diagnostics` now carry a structured view and a summary drawn from it — `subagent ·
  reviewer · 审查侧栏`, `web_search · godot gdextension · rust wasm`, `lens_diagnostics · lsp ·
  paths · full · 2 个目标` — with the task, the queries or the sweep's range in the body above
  the output.
- **An extension dialog outlived the question.** `pi-subagents` asks "switch sessions?" with a
  60-second timeout in RPC mode (`RPC_PROMPT_TIMEOUT_MS`), and pi resolves the default itself
  without writing an event — so the console kept a modal over a turn it had already moved past,
  until something repainted. A request that carries a `timeout` is now dropped here on the same
  clock, with no answer written.
- **A queued notification could hide a question.** `pi-web-access` and `pi-subagents` notify
  before they ask; the draw took the head of the queue, so a toast sat in front of a turn
  blocked on `confirm` and looked like a frozen turn. A dialog now outranks a toast, and the
  toast comes back after the answer.
- **The paging button could weld itself on 载入中….** `loadingOlder` was cleared only by a page
  that arrived; a failed fetch left the control disabled until the conversation was reopened,
  and said nothing about why. It is cleared in a `finally` now, and the failure lands in the
  strip with the bridge's reason.
- **A page that landed after a switch was pasted into the next conversation.** The load carried
  no idea of which session it belonged to, so clicking another session while a 34 MB page was
  parsing put the old turns in front of the new ones. The page now carries the session it was
  asked for and is dropped if the reader has moved on.
- **A duplicate page would have been prepended twice.** Two requests for one offset (a second
  click before the re-render, a retry) could both arrive; a page now has to start strictly
  earlier than the painted one to be accepted.
- **`没有更早的回合了` could never appear.** Its condition was `hasMore === false &&
  oldestOffset > 0`, and `hasMore === false` only holds when `oldestOffset === 0` — so the line
  was dead while the button simply vanished at the top. State now remembers that the reader
  went back, and the line shows then; a conversation that fits on one page still gets nothing.
- **`/api/messages` without a `before` answered with an empty page.** The contract says an
  omitted `before` is the newest page; the code passed `0`, which asks for the page ending at
  the first message — a page with nothing in it. The client always sends `before`, so nobody
  saw it; the test that pins the contract is what found it.
- **The password gate has tests.** `server/auth.ts` decides whether the bridge starts and who
  may reach the operator's shell; it had eight exports and not one assertion. Twenty cases now
  cover the constant-time compare, the cookie's shape and its rotation, the wildcard refusal,
  the four-to-eight-character rule and the five-failure throttle.
- **Where a static request lands is a function, not a paragraph.** The arithmetic lived eleven
  lines into `server/main.ts`, so `/%zz` could ship a 500 and nothing could call it to find out.
  `server/static.ts` answers with the two paths (the file named, the shell to fall back to) and
  the cache header; eight cases pin the escapes and the fallback.
- **Paging a long conversation no longer re-reads the file it pages.** Every `/api/messages`
  call parsed the whole session file: 34 MB measured at 146 ms per page, plus a full copy of
  its 5 136 messages, which a 14-page conversation repeated 14 times. Both readers now share
  one memo keyed on the file's `mtime` and `size` — the stamp changes whenever pi appends, so
  a cached parse cannot be stale. First page 159 ms, every page after it 0–1 ms. The sidebar's
  summary keeps the same memo, now bounded at 512 files instead of growing forever.
- **A pool keeps six processes.** Each live session is a full pi, measured at 195–456 MB, and
  only an hour of idleness reclaimed one, so a dozen sessions opened in an hour stayed resident.
  Past six, the least recently used idle process is stopped; a busy one never is, even when that
  means exceeding the limit. Reopening is free: the file is the archive.
- **A request to a bridge that stopped answering no longer never settles.** The JSON wrapper
  had no deadline — the server stops waiting on pi after 120 s, so 130 s is the honest ceiling —
  and a hung call left its panel spinning with nothing to report.
- **A malformed escape in a static path is a 404, not a 500.** `/%zz` threw inside
  `decodeURIComponent`; the request handler answered 500 for a URL that names no file.
- **`pnpm test` timed out on one runner and passed on the other.** Six waits assert on a spawned
  pi process with a 15-second budget of their own, but vitest's default timeout is 5 seconds per
  test — so on the 2-vCPU runner the inner wait was killed by the harness before it could use
  the time it was given. The suite now allows 20 seconds per test, and a hang is still caught.
- **The way back to the tail no longer covers the line it offers to leave.** `↓ 跟随最新输出`
  was an absolutely positioned pill over the bottom of the transcript, so the offer to leave
  the place you were reading was drawn on top of the place you were reading. It takes a strip
  below the viewport now: the column loses 40px while it shows, and nothing is covered.
- **The whole-turn fold is gone.** With every past turn drawn as question, one line of work and
  answer, a card that hid the turns behind the newest three hid three rows each and cost a
  click to get back. Its card, its range node on the rail, and the quiet variant of
  "载入更早的回合" that existed only to avoid two competing controls went with it.
- **A turn cut by a page boundary was drawn twice, with a wrong number on both halves.**
  `turnsFromMessages` numbered a page's turns by their position in that page plus the offset,
  which assumes the page starts on a user message. A page that starts mid-turn opens a
  synthetic continuation first, so every number in the page came out one too high — measured
  on the 77-turn session in this repo, the six pages numbered `73..78` where the truth is
  `72..77`. The same turn then appeared at two numbers, the boundary join never matched, and
  the six steps above each seam read as a different turn. The number is now the offset plus the
  questions the page holds, and the head that continues the turn the older page ended joins it.
- **A finished turn is now drawn as question, one line of work, and answer.** Folding only the
  newest three turns left every older one as a wall of tool cards and thinking: the delivery —
  the part worth reading — sat under twenty rows of road. Every turn but the newest now folds
  its middle into one line that says what the work consisted of and opens on a click; a turn
  with no answer yet keeps its last two rows, and the streaming turn is never folded.
- **Icons were drawn with square ends, at five sizes, and never answered the pointer.** 39
  glyphs shared a 1.5 stroke with `strokeLinecap="square"` and `miter` joins, filled the 24 grid
  out to `3..21`, and rendered at 10/11/12/13/14px — so at the small sizes a 0.75px line landed
  between pixels and read as grey grit. They now draw through a 0.85 inset with round ends and
  round joins, at one weight (`--icon-stroke`, 1.55 in the grid, 1.3 on screen), in three size
  tiers (12 / 14 / 26) instead of five, and the stroke swells to 2 on hover and 2.5 on press
  rather than the icon moving in a fixed-height row. The two hand-rolled chevrons in the Skills
  and MCP panes became the shared glyph.
- **The `+` button stopped working after the first message of a session.** A new conversation
  was created empty, and its `messageCount` is the number bootstrap handed over — a turn does
  not rewrite it. The guard that decides "reuse the empty session on screen" therefore still
  read *empty*, saw a running process, and returned without doing anything: every `+` after
  the first was silently dead. It now asks the turns on screen as well, and a probe keeps the
  two in step.
- **A fold marker drew a rail node it had no number for.** The compaction seam that sits on a
  page with no turn is a row in the transcript, not a turn: the rail now leaves it out instead
  of labelling a jump target with the previous turn's number and spending window budget on it.
- **`/api/messages` handed back the page the client already had.** A `before` past the end of
  the transcript was clamped to the end, so a client asking for a page it already holds got it
  again and prepended it twice. `before` and `limit` are now validated at the route: a
  non-integer or an offset outside `0..total` is a 400, and an oversized `limit` is clamped as
  documented.
- **"Load older messages" built a malformed URL when no workspace was selected.** The call
  appended `&before=…&limit=…` to whatever `scoped()` returned, so without a workspace the
  path was `/api/messages&before=30&limit=30` — a single nonsense segment. The query belongs
  to the path and `scoped()` now appends the workspace with `?` or `&` as the path needs.

- **The spinner never spun, and neither did six other animations.** Every rule that named one
  of the shared keyframes — `eng-rotate-slow`, `eng-pulse-ring`, `eng-micro-shake`,
  `eng-two-stroke-in`, `eng-blueprint-open`, `eng-hinge-drop` — lived in a CSS module, and the
  build rewrites such a name into a hashed, scoped one that matches no keyframe. The computed
  style said "running", `getAnimations()` was empty, `transform` stayed `none`: no spinner, no
  pulse, no entrance. Shared motion is now an `.anim-*` utility in `global.css`, next to its
  keyframes, and `test/animations.test.ts` fails on any module that names a keyframe it does
  not declare.
- **The folded-steps bar reads as a summary, not as one more step.** No border: a filled pill
  with the faintest card shadow, three quiet bars for the pile, the count kept while open, and
  a chevron that turns instead of a label that moves.
- **Switching away from a running conversation and back no longer looks like a restart.** The
  bridge never stopped the process and never sent an abort; the console replayed the session
  file, which has no half-written answer, and closed every turn — so a live turn read as
  finished with "正在准备这一轮…" under it. A repaint now re-attaches the live turn
  (`status: "streaming"`, `activeTurnId`, deltas land in the same block, no split), and the
  "next turn is starting" row is decided by `pending || (running && activeTurnId === null)`
  instead of by "no turn is streaming" — which also fired after every plain answer, between
  the low-level runs of one turn, and around a compaction.
- **A flaky reducer test.** Two `hydrated()` states 1ms apart were compared whole; the test now
  clones one starting state.

- **A session that was already running when the tab arrived keeps its spinner.** The
  sidebar's flags were written only by `agent_start` frames and by workspace-list refreshes,
  so a turn that started before the paint — a reload, a second tab, a run pi did from the
  terminal — had no flag at all: click that conversation, click another, and the row showed
  nothing while pi was still working in it. Every paint now reconciles the flags against the
  bootstrap's process list, which carries every live session's run state, so the row says
  what the bridge says instead of forgetting a turn it never saw start.

- **A compaction seam is one line, and it sits where the fold happened.** Two faults met in
  the same place. `transcriptPage` admitted *every* seam in the file to the newest page
  whenever that page reached the end of the transcript, so six folds from six different
  moments arrived on a page that held almost none of their messages; `withCompactions` then
  had nowhere to put them but the one turn it could see. And a page painted from its newest
  messages carries several folds at once, each of which drew its own row — two margins, a gap
  and a full-width rule — so the top of the transcript was half a screen of empty paper
  saying the same thing six times. A seam now belongs to the page that holds the message
  following it (plus the tail fold), consecutive folds collapse into one row that counts them
  (`以上对话已压缩为摘要 ×6`) and lists each summary behind the click, and folds older than
  everything on the page become a prompt-less banner above the conversation instead of a
  turn block claiming `#1 · 完成`.

- **A turn keeps the number it has in the conversation.** `#N` was counted from the first
  message of whatever page happened to be painted, so a long session whose newest page begins
  at the twenty-sixth question still labelled that turn `#1`, and loading older pages
  renumbered everything under you. `MessagePage` and the bootstrap now carry `turnOffset` —
  how many user messages precede the page — and every turn number is that offset plus its
  place in the page. Live turns continue from the last number on screen instead of restarting
  at one.


### Added

- **A static demo you can click, and no bridge behind it.** `pnpm run build:demo` compiles the
  same console with one fixture transport: `VITE_DEMO_ONLY` is baked in, so the bridge probe is
  not merely unused but absent from the bundle, and the scripted session moved from one turn to
  six so the conversation fold is visible on the first screen. The build is published by
  `.github/workflows/pages.yml` to GitHub Pages, mounted under `/<repo>/` through
  `LITEPI_PAGES_BASE`. A ribbon above the shell says what the page is and links the source,
  because a fixture-driven console that looks alive is the one thing that must not be guessed
  at. The composer stays usable there and replays one scripted turn, whose answer opens by
  naming itself — a field that refuses every send teaches a reader nothing.

- **The conversation folds, not just one turn.** A session with more than four turns now
  keeps its newest three and puts everything older behind one card: `以上 12 轮已收拢 #1–#12`,
  the question it starts with, and `展开全部`. The card is a card — surface, border, a stack
  mark, its own node on the rail (`#1-12` instead of three dots, so a folded conversation is
  never silently recounted) — because a bare line reads as the top of the page, and whoever
  scrolled looking for turn 4 had no way to know it was one click away. Opening it holds the
  view where the card is rather than snapping to the bottom, and closing goes back to the
  newest turn. The old fold — the middle of one long run — stays, and is now drawn as the
  same kind of card at a smaller scale.

- **A turn that is starting says so.** The gap between a send and the first frame used to be
  empty, which read as a conversation that had stopped. The list now hangs a dashed thread and
  `#7 正在准备这一轮… 0.4s` under the last turn — as a row of its own, because there is no turn
  block yet to carry the loader, and scrolled into view, because an indicator that appears
  just below the fold is not an indicator. It is announced once (not once per tick), and it
  disappears the moment the real turn arrives, so exactly one ring is ever on screen.

- **A long turn folds its own middle.** A turn that thinks and runs bash for ten minutes
  painted a screen of cards for three lines of prose; the cards were the part you scrolled
  past. A run of more than seven working steps now collapses into one line that says what it
  consisted of (`共 48 步 · 思考 24 · 执行 24`), with the newest five left in place, because
  those are what the run is doing right now. Open the line and the whole run renders and stays
  open: a reader who opened it is auditing. Failures are counted on that line instead of being
  pulled back into view — you asked for fewer cards, not a shorter list of problems. Text,
  errors, notices and compaction seams never fold: those are the results, and a result is
  never in the way. Read-only calls keep their own grouper, which the cluster does not stack on
  top of: eight reads are already one line.

- Startup check (`server/preflight.ts`) that runs before the bridge listens: the Node version,
  the `pi` binary and its `--version`, the agent directory and its `sessions/`, the syntax of
  the five files pi reads at startup, the built UI, the free disk space (under 200 MB warns),
  the cookie secret and the projects the console remembers. The terminal gets the warnings and
  errors; the whole report is `GET /api/preflight`, and `?refresh=1` runs it again.
- `litepi-web doctor` runs that check on demand and prints every line plus the changes the
  next start would make. It is report-only: nothing is renamed, written or chmodded. The
  launcher also checks the Node floor (`>= 22.18`) before it does anything else.
- A remembered project whose directory is gone is dropped from the list when its parent
  directory still exists, and its session folders are moved to
  `<agentDir>/litepi-web/trash/<timestamp>/` beside a `manifest.json` instead of being
  deleted, so the transcripts can be moved back. A project whose parent is gone too is
  reported as unmounted and left untouched.
- **A settings dialog with a rail, not tabs.** 设置 at the bottom of the sidebar (`Ctrl+,`)
  opens one subject per row: 会话 (the live switches), Skills, MCP, API 端点, 外观, 设置文件,
  项目, 账户. Skills and MCP are list-and-detail panes — every skill pi would advertise with
  the description it routes on and its `SKILL.md` on click; every declared MCP server with
  its loaded/blocked badge, the trust decision behind it and the command it runs. 外观 holds
  the paper/blueprint choice, which used to be a glyph in the sidebar footer; 账户 holds
  退出登录, which used to sit beside it. API 端点 carries the default model (provider, model,
  thinking level, written to `settings.json`) above the provider panel, so 供应商 is no longer
  a button in the top bar, and the three-tab layout is gone.
- `GET /api/skills` and `GET /api/skill` on the bridge: the agent directory, `~/.agents` and
  the project's `.pi/skills` and `.agents/skills` scanned the way pi scans them, with the
  reason any entry would not load, and one file's text read back behind a containment check.
- **Every size is a whole pixel now.** The console had eight type steps between 8px and
  13.5px, half of them fractional — 9.5px, 10.5px, 11.5px — and a fractional size lands its
  glyph stems between pixels, which is what "jagged" looks like. There are five steps now
  (`--fs-micro` 11 / `--fs-label` 12 / `--fs-body` 13 / `--fs-title` 14 / `--fs-code` 12),
  the smallest text in the app is 11px instead of 8px, hierarchy is carried by weight, case,
  tracking and colour, and `-webkit-font-smoothing: antialiased` is gone: it thins every
  stem, and a thinned stem at 11px is a grey smear.
- **A stored default that the list does not offer still shows.** With no pi process there is
  no model list, so a `settings.json` naming `anthropic` used to render a select reading
  「不指定」: a select whose value matches no option displays the first one. The stored value
  is now its own option, marked 当前列表里没有.
- **The sheet is lifted off the page, and it starts at the top.** In the light theme the
  backdrop was 80% white: a white veil over a near-white page, so the settings sheet looked
  pasted on rather than floating. It dims now (34% ink), gets its own elevation shadow, and
  the sheet is top-anchored with a 560px floor instead of a fixed 720px — the rail's rows are
  measured from a still top edge, so they never move, and a three-row pane no longer opens as
  560px of empty paper under its last row. Each pane closes with its note pinned to the floor.
- **Focus no longer greets you with a black rectangle.** The dialog handed focus to the first
  focusable in the sheet — the ✕ in the header — and Chrome paints `:focus-visible` for a
  script-focused button, so opening settings drew a hairline box around the close icon. Focus
  now lands in the body, and the rail's ring is drawn inside the row (`outline-offset: -3px`,
  `--line-strong`) so it reads as the row's own edge, not as a second selection beside the
  real one.
- **The rail is a tablist.** `aria-current="page"` described seven documents; it is seven
  tabs on one sheet. `role="tablist"`/`role="tab"`/`aria-selected` with a roving tabindex and
  ↑ ↓ Home End — before this, reaching the pane meant tabbing through seven buttons.
- **Group titles now outrank their rows.** They were 11px in `--ink-faint` (2.1:1 on paper)
  over 13px rows: the quietest thing in the pane was the heading. 12px, `--ink-secondary`.
- **Every text tier clears AA on every surface it is painted on.** `--ink-muted` was 3.7:1
  and `--ink-hint` 4.24:1 on the recessed grey — grey enough to read as disabled, which is how
  the Skills descriptions and timestamps looked. New values (`#68686f`, `#6e6e77`) and a test
  (`test/tokens-contrast.test.ts`) that computes the WCAG ratio from `tokens.css` in both
  themes, so a palette edit cannot quietly undo it.
- **Rows are a reading width, not the sheet's width.** A label on the left and its control on
  the right of a 1000px sheet is a 700px jump; pane content is capped at 860px.
- **The switch and the segmented control are primitives now** (`settings/controls.tsx`), not
  private copies inside 会话: two controls of equal weight had two different selection
  languages. A three-row pane also no longer reports `undefined` as 关 — `switchStateText`
  says 未告知.
- **Repeated glyphs removed from the lists.** Eight identical document icons in Skills said
  nothing the rows did not; hairlines do the dividing instead. Project files reveal 复制路径
  on hover, say 受保护 once through a left rule and a legend, and 复制根路径 replaces twelve
  copies of the same button.
- **Amber is for the state that can hurt.** 「手动」 and 未加载 were painted in the warning
  colour; they are neutral now (`data-state="declined"`), and a real caution has its own
  (`data-state="caution"` — 「未启用」on the account pane). 外观 also stops explaining where
  the token file lives and reads the two system preferences it actually obeys.
- **The top bar keeps two numbers.** A meter, one cost, and everything else — per-turn
  tokens, cache split, the second money figure — in the meter's `title`/`aria-label` sentence,
  with units: a bare `$1.4M` became `$1.40`, `862000` became `86.2 万`.
- **Long bodies are reachable by keyboard.** Tool output, a diff, a raw error and a SKILL.md
  that scroll inside a capped box take `tabIndex={0}`, `role="region"` and a name; with every
  scrollbar hidden app-wide, focus was the only way in and there was none.
- **A spacing scale and one more type step.** `--space-1..8` (4px unit) and `--fs-display`
  (16px) join the tokens: 9px/14px pads and a title that competed with 13px rows are what the
  dialog had instead.
- **Skills and MCP are one list each, and a row opens a dialog.** They were master-detail
  panes with a 220px column of names; the column was a second navigation the operator never
  asked for. Now each pane is a single full-width list, a row opens the same detail in a
  dialog, and a pane with nothing in it shows an icon and a sentence in the middle instead
  of a grey line at the top.
- **The settings dialog holds one size.** Seven panes of very different lengths used to
  re-measure the sheet on every click, which moved the next rail row out from under the
  pointer that was about to hit it. It is 1040 × 720 now, clamped to the viewport.
- **会话 has only the general switches.** The session name is renamed on its sidebar row, and
  automatic retry is gone entirely: pi never reports that switch back, so the control could
  only ever guess what it had done.
- **A save button that draws its own check.** The default-model pane saves through an icon
  button: the save glyph retracts and a check draws on for 1.2s, and the whole thing holds
  still under `prefers-reduced-motion`.
- **Lead tips stay off the text you are typing.** A bubble anchored to a button inside a
  dialog landed on the field under the pointer, and the composer's toolbar sits under the
  field, so every one of its six hints was drawn across the line being typed. Tips are
  suppressed in dialogs and in any region marked `data-lead-tip="off"` — the composer is
  one; its buttons keep the same words as `aria-label`s.
- **添加项目 browses the bridge's filesystem.** The dialog opens a directory browser — home,
  `..` through 上级, a filter, and one chip per root — instead of asking for a typed path. The
  listing is produced by the bridge, which knows its own separators: Fedora gets `/`, the
  home directory and its `/media` and `/run/media` mounts, Windows gets one chip per drive
  letter. Nothing is joined in the browser, so a `C:\Projects` row cannot arrive as
  `/Projects`. `GET /api/fs` backs it, returns directories only, never file contents, and
  caps a listing at 2000 entries.
- **The 40-field `settings.json` editor is gone.** The rail has seven subjects left; the only
  thing the console writes into `settings.json` is the default model (provider, model,
  thinking level), from API 端点. The table that drove the editor now holds those three
  leaves, and every key it does not list stays exactly as found.
- **The panes behind the rail.** 会话 holds the five switches pi has always been able to
  take at runtime and the console never sent: `set_auto_compaction`, `set_auto_retry`,
  `abort_retry`, `set_steering_mode`, `set_follow_up_mode`, plus the session name. 设置文件
  edits the agent directory's `settings.json` through a table of 40 fields (kind, enum
  options, range, default, and which three keys pi only honours in that file), saves only the
  leaves that changed, keeps every key it does not show byte-identical, and marks the config
  stale instead of pretending a restart happened. 项目 lists the directory's `.pi` files with
  sizes and dates, reads one of them on demand, and shows both `mcp.json` declarations with a
  loaded/not-loaded badge and the trust decision that gates them.
- `GET/POST /api/settings` (`scope=agent|project`), `GET /api/project-config` and
  `GET /api/project-file` on the bridge. The project file read resolves the real path, so a
  symlink inside a project cannot be used to read something outside it.
- The provider editor now reaches the rest of `models.json`: `headers` (names come back,
  values never do), `compat`, `authHeader`, `oauth: "radius"`, per-model `cost` and
  `samplingParams`, and a 模型覆盖 list for `modelOverrides`. Object fields merge field by
  field, so an override that names only `cost.input` keeps the rest of the price, and an
  override with nothing left in it removes the key.

- The agent directory's `trust.json` is read the way pi reads it: a `null` entry is pi's
  "trust the parent folder" marker, so the walk continues upward instead of reading as
  undecided.

- **`pnpm probe`: thirteen mutations, and the tests that must catch them.** The audit that
  found the gaps in this suite is now a script — it breaks one exact line at a time (the
  empty-session deletion guard, the page offset in turn numbers, the session header
  encoding, the fold sizes, the page size, the idle budget, delta merging, the unknown-setting
  refusal), runs only the tests that should notice, and restores the file in a `finally`. All
  thirteen are caught; before this stretch of work, eight of them were not.

### Changed

- **Opening a session no longer waits for pi to boot before it shows anything.** The click
  first paints what exists *now* — the session file, or a process that is already running —
  and only then asks the bridge to start a process. A cold start costs what it costs (pi's
  runtime, its MCP servers); the transcript is on screen in the time it takes to read a file,
  and a strip over it says `正在启动 pi · 下面的记录来自磁盘` until the process answers. The
  strip waits 200 ms before appearing, so switching between two running sessions does not
  flicker. Measured against a fixture pi with a 1.5 s boot: transcript at ~250 ms, strip
  gone at 1.64 s, no strip at all on a warm switch.
- **Settings panes start with their first row.** The right-hand pane repeated the rail's
  title at twice the size over a drafting rule, and closed with a paragraph pinned to the
  bottom; a three-row pane therefore had a header, a rule, a note, and a scrollbar it never
  needed. The header and the closing note are gone, and the pane's box no longer forces its
  children to grow past the sheet — `会话` measures 617 px of content in a 617 px pane.

- **The top bar is a row of pills, not a row of boxes.** Every readout there was a 1px frame
  around small mono text: the context meter, the background total, the idle note and the abort
  control. They are now borderless filled pills on a 56px bar — 6px of vertical padding inside
  each, 12px between readings, rounded ticks in the meter. Context pressure tints the pill
  instead of drawing a red border around it; the abort control is a soft red pill that fills
  solid on hover. On a phone the run pill keeps its ring and gives its words back to the title.
- **The README is short, and in two languages.** Six hundred lines of reference became
  about two hundred: the seven API tables (69 rows) are gone in favour of the endpoint list
  and a pointer at `server/routes.ts` and `shared/types.ts`, the per-chapter prose became one
  paragraph per area, and the contents list went with the depth that needed it. The hero is a
  real session at work rather than the demo transport. `README.zh-CN.md` mirrors it heading
  for heading — same twelve headings, same four code fences — and both open with a language
  line, because the UI copy is Chinese and the Chinese reader should not get the older file.
  Commands, paths, env vars and identifiers stay English in both, so they can be diffed.
- **The demo transport lists this repository.** Its file fixture was the pre-rename
  monorepo (`apps/litepi-web/server/pi-rpc.ts`), so the `@` menu, the file panel and the
  scripted bash card all named files that no longer exist. The demo now mirrors `server/`,
  `web/src/…`, `test/` and the rest, so the offline page reads as the real thing.
- **The BG panel owns its own flag.** `ConsoleState.bgOpen` and the `set_bg_open` action were
  never dispatched from anywhere; the top bar was keeping the same boolean in local state.
  The dead state and action are gone, so there is one place that decides whether the panel
  is open.
- **A lead tip lets go on its own.** The tag that names a control used to stay as long as
  the pointer rested on it, so after a click that opened the right drawer it hung over the
  panel it had just uncovered. It now hides when its button is clicked and after a 3.5s
  dwell budget, whichever comes first.
- **The right drawer is two panels, and it animates.** 会话检视 (identity, context, spend,
  queue) and 项目目录 (the workspace tree, filterable, click a file to get its `@path` in the
  composer) each have a top-bar button: the same button twice closes the drawer, the other
  one switches the content with a short entrance. Closing no longer blanks the panel in one
  frame: the shell slides (transform on narrow screens, width on desktop) and the content
  stays mounted for the transition.
- **A new session starts with the click.** `+` / `Ctrl+N` / `/new` used to open a draft with
  no process and no file, so the model and reasoning menus — which are RPC calls into a
  session's process — stayed read-only until a message was sent, and picking a model cost a
  turn. The click now starts pi and paints the empty conversation, with the sidebar row
  reading `新会话 · 未开始`. Asking for a new session while an empty one is already on screen
  reuses it instead of leaving a second process and a second file behind, and leaving a
  conversation nobody spoke in deletes it: the rail and the session tree keep no drafts
  behind, while a turn in flight, a pending send or a compaction is never "empty".
- **pnpm is the package manager.** `pnpm-lock.yaml` is the only lockfile; `packageManager`
  pins the version and CI installs with `--frozen-lockfile`, so a lockfile that disagrees
  with `package.json` fails instead of being silently regenerated.
- **`pnpm dev` starts both halves.** `vite` alone proxies `/api` to a bridge it does not
  start, so every request came back `ECONNREFUSED` and the console looked broken rather
  than unstarted. The script reuses a bridge that already answers, starts both otherwise,
  and stops the other half if either one exits.
- **Dead projects are pruned from the session tree too**, not only from remembered
  workspaces: a project relative to a deleted directory that only `sessions/` still knows
  (a pi run from a terminal) was listed in the sidebar and answered `404` when opened. Its
  folder moves to the trash like any other, and the same "parent still exists" rule decides
  deleted from unmounted. A folder that also holds a live project is left in place and named.
- **Empty session folders are removed.** A deleted session leaves its folder behind with
  nothing in it: invisible in the sidebar and permanent. The startup check removes one only
  after a listing comes back empty, so no transcript is ever touched.
- **A tab on a pruned project recovers by itself.** If the startup check removed the
  directory this tab was painting, `GET /api/bootstrap` can only answer `404 no such
  directory`; the console now forgets that workspace and takes the bridge's own choice
  instead of leaving an error on a tab whose row no longer exists.
- **The dev proxy can POST.** `Origin` (the Vite port) and `Host` (the bridge's) disagree
  behind a proxy, so the request guard refused every POST in `pnpm dev` — logins and the
  first session open included — while GETs worked. `LITEPI_ALLOW_ORIGINS` names the dev
  origin; the Host check still applies.
- **A busy port says so.** `EADDRINUSE` is now a one-line message naming the host, port and
  `LITEPI_PORT` escape hatch instead of Node's unhandled `error` event stack trace.


- `litepi.config.json` that is not valid JSON is now fatal: the bridge refuses to start and
  says why, instead of running on defaults that may differ in every field. A value it cannot
  use is still ignored, but with a warning that names the key, and an unknown key is reported
  as well.
- The startup check tightens an `auth-secret` that other users can read to `0600`, and sets a
  `workspaces.json` that is not JSON aside as `workspaces.json.corrupt-<stamp>` instead of
  overwriting it.

### Internal

- **The mutation probe counted crashes as kills.** `scripts/mutation-probe.mjs` caught every
  throw and called it KILLED, so a renamed test file, a missing `npx` or a vitest that died before
  collecting anything all scored as "caught". It reads the exit status now: 0 survives, 1 is a red
  run, anything else — including the runner's own "no test files found" — is ERROR, which the
  summary counts as not caught.
- **`npm run check`'s provider-catalog step verified nothing on CI.** Without a local pi it
  printed "skipped" and exited 0. It imports the checked-in file, fails if it lists no providers,
  and says what it did and did not compare.
- **The Node floor was a version the test dependency refuses.** jsdom 31 declares
  `^22.22.2 || ^24.15.0 || >=26.0.0`; `.nvmrc`, `engines`, the CI matrix, the Pages workflow and
  both READMEs said 22.18. All five say 22.22.
- **A CSS module that loops must stop under reduced motion.** `test/animations.test.ts` gained
  the guard; the entrance frame's scan was looping `infinite` with no `prefers-reduced-motion`
  block, which the global rule collapses into a 1ms strobe.
- **The four boundaries are a check, not a habit.** `scripts/check-boundaries.mjs` (no
  dependencies, ~150 lines) runs inside `npm run check`: `server/` may not import `web/`,
  `web/` may not import `server/`, `shared/` imports nothing of ours, a feature may not
  import another feature (the one real exception — the settings dialog hosting the provider
  editor — is listed with its reason), the reducer and its helpers may not import React, and
  a source file past 500 lines is refused unless it is on a ratchet list that may shrink and
  never grow. The two violations that existed are gone rather than excused: `CopyButton`
  moved into `primitives/`, `sessionLabel` into `state/labels.ts`.
- **Nine files over a thousand lines became none.** `console-store.tsx` (2010) is now
  `state/{types,queue,turns,events,reducer}.ts` behind a 235-line provider;
  `server/routes.ts` (1100) is a 62-line barrel over `server/api/<domain>.ts`;
  `ProvidersPanel.tsx` (1325) is a shell and three siblings over `providers/draft.ts`;
  `server/preflight.ts`, `server/providers.ts`, `server/sessions.ts`, `server/api/session.ts`,
  `InferenceStream.tsx`, `EngineeringComposer.tsx`, `WorkspaceSidebar.tsx` and `client.ts`
  each became a shell plus modules that answer one question, and the four stylesheets over 700
  lines were split by the surface they style. The ratchet list is now **empty**: no file in
  `server/`, `shared/` or `web/src/` is over 500 lines, and the check refuses the next one.
- **The demo transport is no longer on the critical path.** It was imported at module scope,
  so every tab downloaded 1003 lines of scripted session before knowing whether a bridge
  would answer. It is now a factory resolved with `await import()` inside the fallback
  branch of `createAdaptiveClient`: the first chunk drops from 556 kB to 538 kB (171 → 165 kB
  gzip) and a tab that reaches a bridge never fetches the 19 kB demo chunk.
- **The wire contract is split by subject, and the browser opts in by name.**
  `shared/types.ts` is now an explicit barrel over `shared/types/{common,session,events,
  settings,workspace}.ts`, and `web/src/api/types.ts` lists the wire types it re-exports
  instead of re-exporting everything with `export *`. There is no `export *` left in the
  repository, and `test/shared-types-barrel.test.ts` holds the barrel to the module name set.
- **A stylesheet class has to exist.** `test/css-classes.test.ts` reads all 54 modules and the
  847 `styles.*` references into them, and fails when a component asks for a class its module
  does not define — a CSS module's class strings are not type-checked, so a rule that moved one
  file over renders as `className={undefined}` with no error and no border. The other direction
  fails too, against a ratchet list, and that list went from 20 rules to 12: the eight it
  exposed were dead.
- **Colour literals and inline styles are gone from the design system.** Fifteen hex and
  `rgba()` values in the primitives, the inspector, settings, sidebar and telemetry modules
  became nine role-named tokens in `web/src/tokens/tokens.css`, each declared with exactly
  the value it replaced, and the appearance tab's preview swatches are declared once with a
  comment saying why they must not follow the active theme. The contrast test still holds
  every text tier at AA.

## [0.1.0] - 2026-11-29

First public release.

### Added

- Bridge (`server/`) that starts one `pi --mode rpc` process per session and translates its
  frames into HTTP + SSE for the console; it never sends `switch_session`, so a turn in one
  session keeps running while you read another.
- Console (`web/src/`) with a transcript that renders thinking, tool calls and markdown,
  a composer with model / reasoning / `@file` / `/command` affordances, a local queue for
  prompts typed during a turn, diff-and-revert for a turn's files, and paged history.
- Password gate with an HMAC cookie, a 5-per-minute failure limiter, and a refusal to bind
  a wildcard address without a password.
- Session lifecycle without surprises: opening the console or picking a session starts that
  session's process; the bridge itself starts nothing; a draft session touches disk only on
  its first message.
- Real fork: copying a session up to a turn into a new file (the original is kept and
  renamed `(已分叉)`).
- Cascade project deletion, "stop all", and a background-session panel.
- `bin/litepi-web` launcher, `litepi.config.json` with environment overrides, and a demo
  transport so the UI stays explorable with no bridge.
- 300+ tests; `pnpm run check` also verifies the generated provider catalog is current.
