# LitePi-Web

[English](README.md) · [中文](README.zh-CN.md)

[![CI](https://github.com/MakinoharaShokosans/LitePi-Web/actions/workflows/ci.yml/badge.svg)](https://github.com/MakinoharaShokosans/LitePi-Web/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node](https://img.shields.io/badge/node-%E2%89%A522.18-informational.svg)](package.json)

A browser console for the **pi** coding agent: it drives real `pi --mode rpc` processes
through a small HTTP bridge and paints what they do as an engineering instrument.

![The console on a live session: tool calls folded into single rows in the transcript, the project tree open in the right drawer](docs/screenshot.png)

_One session working through a long task: every tool call is a row with its duration, the
thinking that led to it folds away, and 项目目录 is open on the right. More screenshots:
[会话检视](docs/drawer-session.png) · [项目目录](docs/drawer-files.png) ·
[a phone](docs/narrow.png)._

It is for the screen the TUI does not have: several conversations on one page, one of them
still running while you read another, every project pi knows about in one rail, and the same
console from a phone. Nothing is hosted for you — start the bridge yourself.

- **A process per conversation.** Switching sessions only changes which process the view
  talks to, so a turn in progress keeps running.
- **A transcript built for tool output.** Read-only calls fold into one row, `edit` shows a
  diff, long output scrolls in a bounded box, ANSI colours become readable colours, and a
  failure is a card with the next action on it.
- **A composer that names its controls.** Model and thinking level, steering or follow-up,
  images, `@file`, `/` commands — as words, not glyphs.
- **pi's own sessions.** The sidebar is a project tree over pi's session directory; the right
  drawer reads the session and the workspace tree.
- **Not a fork.** The bridge never reimplements the agent: models, tools, skills, extensions
  and provider keys are whatever your pi install already has.

```text
browser ──HTTP+SSE──> bridge (node) ──JSONL──> pi --mode rpc (one per session)
```

> **Unofficial.** Not affiliated with or endorsed by the pi authors.
> **UI copy is Chinese today**; the code and comments are English.

## Contents

- **Start here** — [Install](#install) · [Password](#password) · [Development](#development).
- **The console** — [Sessions and processes](#sessions-and-processes) ·
  [Composer](#composer) · [Transcript](#transcript) · [Right drawer](#right-drawer) ·
  [Runtime control](#runtime-control) · [Keyboard](#keyboard) ·
  [Narrow screens](#narrow-screens).
- **The bridge** — [Providers and keys](#providers-and-keys) ·
  [Startup check](#startup-check) · [Configuration](#configuration) ·
  [Bridge API](#bridge-api) · [Layout](#layout).
- **Also** — [Notes](#notes) · [License](#license).

## Install

- **Node ≥ 22.18** — the bridge is TypeScript run directly by Node (native type
  stripping), so the server has no build step. Node 20 fails on syntax.
- **pi installed and configured** — `pi` on `PATH` (or `LITEPI_PI_BIN`), an agent
  directory at `~/.pi/agent` (or `PI_CODING_AGENT_DIR`), and at least one provider key.
  Built and tested against `@earendil-works/pi-coding-agent` 1.7.0.
- Nothing else: 4 runtime dependencies (react, react-dom, marked, dompurify).

```bash
pnpm install                                       # from the repo root; pnpm is the package
                                                   # manager (pnpm-lock.yaml, packageManager)
cp litepi.config.example.json litepi.config.json   # optional: the defaults already work
pnpm run build                                     # dist/web
pnpm start                                         # bridge + built UI on http://127.0.0.1:4319
./bin/litepi-web doctor                            # startup check: reports, starts nothing
```

`litepi.config.json` next to this file holds `host`, `port`, `password` and three behaviour
switches (`startup.openSession`, `session.idleTimeoutMs`, `allowOrigins` — an origin list
only a development proxy needs). The example ships loopback-only
and without a password; the file itself is gitignored, because once it holds a password it
is a secret. An environment variable still wins for a one-off run:
`LITEPI_HOST=0.0.0.0 LITEPI_PASSWORD=... pnpm start` exposes it to the network with a gate.

`./bin/litepi-web` is the launcher: a POSIX `sh` script that resolves its own path (through
symlinks), reads `port` from `litepi.config.json`, probes `/api/health` so that starting it
twice only prints the URL, and then `exec`s the bridge. It checks the Node floor (`>= 22.18`)
before anything else and exits 1 with the version it found if the interpreter is older.
`./bin/litepi-web doctor` runs the startup check and exits instead of serving; it never
starts a bridge, probes a port or opens a browser — see [Startup check](#startup-check).

### Password

A bridge that listens on `0.0.0.0` must have a password: it holds your shell and your
provider keys, so `litepi-web` refuses to start on a wildcard address without one. The
example config stays on loopback and needs none; to reach the console from a phone, set
`"host": "0.0.0.0"` and a `password` in `litepi.config.json` (or `LITEPI_PASSWORD`) — 4 to
8 letters and digits, which is what a phone keyboard makes tolerable and what `litepi-web`
will accept. The browser asks for it once and keeps a cookie for 30 days;
the cookie is an HMAC over a secret persisted beside the state file, so a bridge restart
does not sign every device out.

`/api/health`, `/api/auth` and `/api/auth/status` are the only endpoints reachable
without the cookie; `/api/health` answers `{"ok": true}` and nothing else, and the auth
pair exists so the login page can ask a question it is not allowed to answer yet. Every
other `/api/*` call, including the event stream, needs the cookie. Passwords travel in
clear text over plain HTTP: on an untrusted network, put the bridge behind TLS or a
private overlay network instead of trusting the password alone.

### Development

```bash
pnpm dev                    # bridge on :4319 and Vite on :5174, together
pnpm test                   # vitest, server and web logic
pnpm run check              # type check + provider table is current
```

`pnpm dev` starts both halves, because they are one page: Vite serves the UI and proxies
`/api` to the bridge, so a Vite server without a bridge answers every request with
`ECONNREFUSED` and the console looks broken rather than unstarted. Ctrl-C stops both, and if
either exits the other is stopped instead of being left to serve proxy errors. The halves can
still be run alone with `pnpm dev:web` and `pnpm dev:server`; the proxy reads
`LITEPI_PORT` and `litepi.config.json` like the bridge does, so a moved bridge needs no
second edit here. It also names its own origin in `LITEPI_ALLOW_ORIGINS`, because the page
arrives from Vite's port while `/api` lands on the bridge's — without that the request guard
sees `Origin` and `Host` disagree and refuses every POST, which is what a login attempt and
the first session open are.

Without a bridge the UI falls back to an in-browser demo transport
(`web/src/api/mock-transport.ts`) so the layout stays explorable offline; the top bar
shows `DEMO TRANSPORT` when that happens. That is what a `vite` server on its own looks
like, and the fixture paths in its sidebar (`/home/dev/…`) are demo data, not your disk.


## The console

### Sessions and processes

A session is one pi process. Switching sessions in the sidebar only changes which
process the view talks to, so a turn started in one session keeps running while you read
another — nothing is aborted and nothing is re-read from disk. The alternative, pi's own
`switch_session` RPC, replaces the session inside a process and aborts the outgoing turn,
so the bridge never sends it.

Sessions of one directory share nothing but the directory: two of them can run at the
same time, in this tab or another, and a session running elsewhere spins on its own row
while a finished one leaves a dot, shown on the project row as well while the group is
collapsed. A project row never shows a run state: one directory can hold many sessions,
so a spinner there would not say which one is working. The
bridge sets no limit on how many run; each costs the memory of one node process, and one
that has been idle for an hour is stopped and restarted from its file on the next click.

A new conversation starts with the click (`＋`, `Ctrl+N` or `/new`): pi runs before the
first message, so the model and reasoning menus work from the start instead of unlocking
only after a turn has been spent. Asking again while an empty session is on screen is the
same click: it reuses that session rather than leaving a second process and a second row.

Leaving an empty conversation deletes it — another session, another project, a new one —
and `丢弃这个空会话` does the same without leaving. A turn in flight, a pending send or a
compaction is never "empty": those are what the file on disk does not show yet, so the
message count alone cannot decide it. A conversation nobody spoke in is one the console
can ask for again, and the rail and the session tree stay free of rows that never held
anything.

A session has no `.jsonl` before its first message, so a process alone is the only trace
of a session you just created: the rail lists it anyway (dated from the process start),
which keeps it reachable — and stoppable — instead of running invisibly. The top bar adds
a `BG` readout (count, tokens, cost) for every session outside the painted one, since
their spend would otherwise only appear when you opened them. The session a workspace was
last painted at is remembered in `localStorage`, so returning to a project lands on the
session you left rather than on whichever is newest.

Stop is per session (`■ 停止这个会话的 pi 进程` in a session's `⋯` menu) and per project;
both ask first, and both leave the session file alone.

The sidebar is a single project tree: one row per directory, whether the bridge has a
process for it or only found sessions on disk. `＋` in the section header adds any
existing directory (`~` allowed); a project row carries its sessions under a chevron, and
its hover actions are `＋` (new session there) and `⋯` (copy path, stop the processes, or
drop the project from the list).

The directory list lives in `<agentDir>/litepi-web/workspaces.json` (its own directory: the
bridge never touches pi's settings, models or sessions). Restarting the bridge resumes
the directory you were last in, at its newest session; the others come back as remembered
entries with no process and start one when you click them. Removal is split on purpose:
`关闭 pi 进程` stops the processes of that directory and keeps the entry, `从侧栏移除` drops
a stopped entry from the list. A project that still has session files stays visible either
way, because the tree is built from both sources.


### Composer

- `Enter` sends, `Shift+Enter` adds a line, and `Esc` stops the running turn. Stopping is a
  two-step key: the first press puts up `再按一次 Esc 中止当前回合` with its cost, the second
  one inside two seconds stops the turn. A click on 中止 needs no confirmation — a click is
  deliberate, and a key that sits next to every other key press is not.
- Model and reasoning strength live on the composer's left corner; `THINK` shows a
  locked label when the model has a single level instead of a one-item menu.
- `＋` on the right opens a labelled menu (附加图片 / 引用工作区文件 / 快捷指令 /
  压缩上下文) instead of sending the draft; new sessions are in the sidebar and on
  `Ctrl+N`. The row holds only three controls, so no glyph has to be guessed.
- `/` completes commands: local `new` / `compact` / `clear` plus pi's own commands and
  skills. A command that goes to pi keeps a row of its own in the transcript even though pi
  answers with the text the skill or template expanded to; a command the bridge refuses
  takes that row back off.
- `@` completes file paths from the workspace (heavy directories such as
  `node_modules` are skipped). `Tab` inserts `@path` as text, exactly like the TUI does;
  `Shift+Tab` (or the `内联` button on the row) attaches the file's content instead — the
  hint under the composer says 把文件内容附进消息 rather than naming the mechanism — and
  the bridge reads it when the message is sent. Chips above the textarea show what is
  attached, and a refusal — too large, binary, outside the workspace — appears above the
  input rather than in the transcript.
- Images: paste, drop, or pick a file. Up to 8 per prompt, shown as chips with a
  thumbnail and a remove button.


### Transcript

A turn renders as one block: what you asked, what pi did, and what it answered. The
column is 70% of the pane and centred (84% below 1200px, 96% below 900px), and the
composer and the 思考 control use the same width, so field, code blocks and answer share
both edges instead of stretching to the window.

- **Tool calls fold.** A run of read-only calls (`read`, `grep`, `find`, `ls`) becomes one
  row — `已检查 读取 4 个文件 · 搜索 2 次` — that opens into the individual calls. Anything
  else (text, thinking, `edit`, `bash`) breaks the run.
- **`edit` shows a diff.** The replaced lines come from `edits[].oldText`, the new ones
  from `newText`; `write` shows what it wrote and `bash` its command, exit state, and
  output. Every other tool falls back to arguments JSON plus output.
- **Output is bounded.** Tool and terminal output scroll inside a 320px box, so a build log
  cannot stretch the transcript. ANSI colour codes are parsed into readable colours
  instead of being printed as escape sequences: the 16 basic colours follow the theme,
  and the 256-colour cube and truecolor (`38;5;n`, `38;2;r;g;b`) keep their exact value.
- **A turn ends with what it changed**: `本轮改动 3 个文件` plus the paths, each clickable
  to copy. Finished turns also offer 复制提问 / 编辑重发 / 复制回答 / 重新生成.
- **Failures are cards.** The message is reduced to a headline (`请求被供应商拒绝 (400)`),
  URLs become real links, `查看原始错误` unfolds the raw text, and 重试 / 换个模型重试 are
  one click. Compaction failures drop those two actions: there is no prompt to resend.
- **Compaction leaves a seam.** `以上对话已压缩为摘要 · N → M tokens（点击查看）` unfolds
  the summary pi substituted for the earlier turns. Compaction is not a turn — a manual
  `/compact` runs on an idle session and a threshold check folds the context before the
  next prompt — so the seam lands on the last turn, or on a turn of its own in a session
  that has none. Seams also come back from the session file: every bootstrap replays them
  onto the message history, so a reload does not silently lose where the context was cut.
  A compaction in progress shows as `上下文压缩中…` in the transcript and 压缩中 in the
  status pill; aborting it (`Esc` twice, or 中止) replaces both with `压缩已中止` and draws
  no seam, because the earlier turns are still there.
- **File paths in prose are copy targets**: clicking an inline `code` span that names a
  file copies it and shows 已复制.
- **Streaming stays cheap.** While a message grows its Markdown is re-parsed at most every
  60ms instead of per token, and each turn is memoized on its own object, so a new delta
  never re-renders the turns above it. Bridge events are queued and applied once per
  animation frame rather than once per token, and the sidebar's project rows are memoized
  on the state they read, so a delta repaints the transcript and the counters — not the
  project tree, the composer, or the right drawer.


### Right drawer

Two read-only panels share one drawer, each with its own button in the top bar:

- **会话检视** (`Ctrl+I`): session id and log path (both copy targets), message and turn
  counts, context occupancy as a meter, the token breakdown, and the queue depths.
- **项目目录**: the workspace tree from the same bounded listing as the `@` menu — build
  and VCS directories skipped, capped, truncated listings say so. A directory is a
  disclosure; clicking a file appends its `@path` reference to the composer, and a filter
  turns the tree into a flat list of matching paths. Switching projects refetches the tree:
  a listing painted an hour ago is not what the agent just changed.

Which panel is up lives in the console state, not in the drawer, so the two top-bar buttons
and the sidebar's 检视 toggle all agree on what is showing, the second click on the same
button closes it, and the other button switches its content instead of opening a second
drawer. Only the open panel's content is painted; switching replays a short entrance rather
than snapping one panel's numbers into another's frame.

The drawer moves both ways. On a desktop it is a 296px width transition, so the transcript
gets its column back as the panel leaves, while the content keeps its own width and is
uncovered by a wipe; below 1100px it is a `transform` slide over a scrim, which the
compositor runs without touching layout. The shell stays mounted at zero width while closed
— an element inserted already-open has no earlier style to transition from — and
`prefers-reduced-motion` reduces the whole thing to one frame.

![The 会话检视 panel: session id and log path with copy buttons, a context occupancy meter, the token breakdown, queue depths](docs/drawer-session.png)

_会话检视: identity and log path (both copy targets), context occupancy as a meter, the
token breakdown, and what is waiting in the queue._

![The 项目目录 panel: the workspace tree with server expanded, a filter field above, and a footer counting the items](docs/drawer-files.png)

_项目目录: the workspace tree from the same walk as the `@` menu, filterable, with a
directory open and the item count in the footer._


### Runtime control

- While a turn runs the send button becomes 中止 (or press `Esc` twice), and during a
  compaction the same control appears in the top bar. pi sends no result for a tool that was
  cut off, so the card is closed as `已手动中止` instead of spinning forever, and the turn
  header says the same.
- A message sent during a turn is either **立即插入** (steer: pi inserts it into the running
  turn) or **等本轮结束** (follow-up). The queue strip above the composer names each queued
  message and clears them all; the choice is a toggle in the same strip.
- `CTX` turns amber at 70% and red at 85% of the window, with the reason in its tooltip.
- If the stream to the bridge drops, a `LINK LOST` bar appears with 重连; the browser's own
  retry repaints from the bridge when it comes back, so a restarted process does not leave
  a stale transcript behind. A session running in another workspace spins in the sidebar,
  and a finished one leaves a green (or red) dot until you open it.


### Keyboard

`Ctrl+B` toggles the sidebar, `Ctrl+I` the 会话检视 panel (closed by default: it is a
read-only monitor and the transcript gets the width), `Ctrl+N` starts a session, `Ctrl+K`
focuses the sidebar's search, and `Esc` stops the running turn after asking once. A menu or
a dialog takes the first `Esc` for itself. The two drawer buttons in the top bar need no key:
the second click on one closes it, the other switches panels. The 思考 display mode lives
above the transcript, not in the drawer.


### Narrow screens

Below 1100px the rail is a drawer: collapsed it keeps its own 48px column so the
transcript is never covered, expanded it floats over the content behind a scrim. Below
700px the top bar drops the workspace chip and the provider label to a glyph, the model
name drops its `MODEL:` prefix and truncates instead of wrapping, the keyboard hint line
and the CTX/USD meter go away, and controls grow to thumb sizes (32px icon buttons, 36px
rows, 32px turn actions, 34px form fields). Buttons keep their glyph and drop their word
below 700px — the turn actions, the rail's footer toggles and the stop control are all
icon-only, so four controls fit on one line where four two-word labels wrapped. The right
drawer becomes an overlay of `min(320px, 86vw)` behind its own scrim instead of squeezing
the transcript into a column of wrapped text, and the provider form drops to one field per
row: inputs cannot shrink below their intrinsic width, which used to push the model fields
out of the dialog.

`interactive-widget=resizes-content` plus `100dvh` keeps the composer above the on-screen
keyboard, and `viewport-fit=cover` with `env(safe-area-inset-*)` keeps the shell clear of
the notch and the gesture bar when the page is added to the home screen.

<p>
<img src="docs/narrow.png" width="360" alt="A phone-width console: the rail collapsed to a 48px column of glyphs, the model and thinking selectors on the composer">
<img src="docs/narrow-drawer.png" width="360" alt="The right drawer as an overlay over the transcript, the rail still visible behind the scrim">
</p>

_Below 700px: glyphs instead of words, and the composer still carries model and thinking.
Below 1100px: the drawer floats over the transcript instead of squeezing it._


## The bridge

### Providers and keys

The plug button in the top bar edits the two files pi reads for model access:

- `models.json` — providers (`baseUrl`, `api`, `models[]`) and, optionally, their keys.
  Adding one here is how you point the console at an OpenAI-compatible endpoint.
- `auth.json` — the keys `pi auth login` stores, one `{type: "api_key", key}` per
  provider. The panel can also write these, for a builtin provider or any id you type.

Keys are **write-only**: the bridge stores them and never sends one back to the
browser, so a saved key only shows as text naming its source (`密钥 · models.json`,
`密钥 · auth.json`, `密钥 · 环境变量 NAME`, `账号已登录 · auth.json`). Omitted means
"leave it", empty means "clear it". Files are written atomically with mode `0600`.

The panel is one list, not one tab per file: every provider pi can use appears once,
whether it comes from `models.json`, from a key in `auth.json`, or from the environment.
A row is quiet while it works and only colours its state when something needs a
decision (`未配置密钥`, `pi 没有加载它，配置可能有误`). Its actions are 编辑, 设置/更新密钥,
移除密钥, 注销账号, and removing a `models.json` entry. A built-in provider is added by
pasting a key — no `models.json` entry is needed.

The form validates in place: an empty or malformed id, a `baseUrl` that is not
`http(s)://`, an empty `api`, or a missing/repeated model id says why next to the field
and blocks the save; 保存 stays clickable so pressing it is what reveals the hints.

Editing a provider rewrites only the fields the panel shows: an existing entry keeps
its `headers`, `compat`, `modelOverrides` and any per-model metadata (`cost`,
`inputLimits`, ...) under the same model id. A model id you remove loses its row.

pi reads these files once at startup, so a save restarts the workspace's process: the
bridge stops it, starts it again and switches back to the same session, model and
thinking level. Nothing else is lost — sessions are on disk. When a turn is running the
restart would abort it, so the panel only offers the **重载 pi** button and says why.
Files edited by hand are picked up by **重新读取配置** at the bottom of the list, which
restarts pi without writing anything.

pi's answer is not proof that the endpoint works, so the panel has **测试连接**: the
bridge sends one `GET` to the provider's model list (`/models` for OpenAI-style APIs,
`/v1/models` for Anthropic and Mistral, `?key=` for Google) with the configured key and
reports the status, the model count, or the reason (refused connection, DNS failure,
expired certificate, HTTP body). An `api` value it does not know says so instead of
guessing.
It reads only, so a wrong URL cannot send a billable request. `!command` keys are never
executed by the probe.

An `oauth` credential is never overwritten here; the bridge refuses and says to run
`pi auth logout <provider>` first.


### Startup check

Before the bridge listens it runs one check of the machine it is about to run on, and this
is also where the project list is pruned. The checks are: the Node version it was started
with, the `pi` binary (runnable, and answering `--version`), the agent directory and its
`sessions/` folder, the syntax of the five files pi reads at startup (`settings.json`,
`models.json`, `models-store.json`, `auth.json`, `trust.json`), the built UI under
`dist/web`, the free space on the volume holding the agent directory (under 200 MB warns),
the cookie secret, and the projects on disk — both the ones the console remembers and the
ones only the session tree still has (a pi run from a terminal leaves one there). A check
that is fine stays quiet, so a healthy start prints two check lines and not a wall of
green; the full report is `GET /api/preflight`.

Four things are ever changed, and only when they are provably safe:

- **A project whose directory is gone** is dropped from the list — but only when its
  **parent directory still exists**. A missing parent is what an unmounted drive, a share
  that is down and a volume that is not ready all look like, so such a project is reported
  under `unmounted` and left untouched. The session tree is checked the same way, because
  it is where the sidebar comes from: a dead project that the state file never held leaves
  only there, and dropping the entry without moving its folder would leave a row that
  cannot be opened. Its folders are **moved, never deleted** — into
  `<agentDir>/litepi-web/trash/<timestamp>/`, beside a `manifest.json` that records every
  move — and only when every session in the folder belongs to a dead project: pi names
  folders after a project but does not promise it, and a folder shared with a live project
  stays where it is. That trash folder is the only copy of those transcripts, so recovery
  is a `mv` back into `sessions/` plus `＋` in the sidebar to add the directory again.
- **A session folder that holds nothing at all** — left behind by a deleted session — is
  removed, since removing an empty directory deletes no transcript; a folder is only
  removed after a listing comes back empty.
- **A cookie secret** other users can read is set to `0600`, and one shorter than 32
  characters is replaced — which signs every device out.
- **A `workspaces.json` that is not JSON** is renamed to `workspaces.json.corrupt-<stamp>`
  instead of being overwritten, so the console starts with no projects and the old file is
  still there to read.

Everything else is reported rather than repaired: a missing or non-answering `pi`, an
unreadable agent directory, a `*.json` pi cannot parse, a missing UI build and a disk close
to full each say what to do about it. A file that cannot be fixed here is never touched: a
broken `settings.json` is pi's file, not the console's.

`litepi-web doctor` runs the same check on demand and prints all of it: one line per check
with its detail indented under it, then the `changes` section as `would …` lines (nothing is
renamed, written or chmodded in this mode), then any unmounted paths, then a verdict. It
exits 1 when there is an error and 0 otherwise, so it works in a script.
`GET /api/preflight` returns the report as JSON and needs the cookie like every other API
call; `?refresh=1` runs the check again — mounting a drive or fixing `settings.json` should
not need a restart.

The report is also where a typo in `litepi.config.json` shows up: an unknown key and a value
the bridge cannot use are listed with the key named instead of silently falling back to a
default. A file that is not valid JSON at all is fatal, see
[Configuration](#configuration).


### Configuration

| Variable | Default | Meaning |
| --- | --- | --- |
| `LITEPI_HOST` | `127.0.0.1` | bridge bind address |
| `LITEPI_PORT` | `4319` | bridge port |
| `LITEPI_CWD` | `process.cwd()` | workspace opened first, and the default for requests without `cwd` |
| `LITEPI_PI_BIN` | `pi` | pi executable |
| `LITEPI_PI_ARGS` | empty | extra args before the per-session `--session <file>` and `--mode rpc` |
| `LITEPI_PASSWORD` | from the file | login password; required when `host` is a wildcard address (`0.0.0.0` or `::`) |
| `LITEPI_STARTUP_OPEN` | `0` | `1` starts the resumed workspace's pi process at boot |
| `LITEPI_IDLE_TIMEOUT_MS` | `3600000` | idle budget before a process is stopped; `0` never reclaims |
| `LITEPI_OPEN` | `0` | `1` makes `bin/litepi-web` open the URL in a browser |
| `LITEPI_ALLOW_ORIGINS` | empty | comma-separated origins allowed besides the bridge's own; `pnpm dev` sets the Vite origin |
| `PI_CODING_AGENT_DIR` | `~/.pi/agent` | where sessions are listed from |
| `LITEPI_STATE_FILE` | `<agentDir>/litepi-web/workspaces.json` | remembered workspaces and the last active one |

`litepi.config.json` is read once at startup, before anything else. A file that is not valid
JSON is **fatal**: the bridge refuses to start and prints the parse error, because every
setting would silently fall back to its default — and a console that looks password-protected
while listening on `0.0.0.0` without a password is worse than one that stops. A value that is
wrong (`"port": "4319"`) or a key the bridge does not know is not fatal: it is ignored with a
warning that names it, so a typo shows up instead of being quietly dropped. `litepi-web doctor`
lists both without starting a bridge.


### Bridge API

All responses are JSON; `/api/events` is SSE carrying pi's session events, each frame
tagged with the `workspace` and the `session` it came from. Every request names its
workspace — `?cwd=` for GET, `cwd` in the JSON body for POST, omitted means the bridge's
current workspace (the resumed one, or `LITEPI_CWD` when it was set) — and the session it
acts on, in the `X-Pi-Session` header. The header value is percent-encoded, because header
values are ISO-8859-1 and a session path can hold any Unicode the file system allows (pi
names its session directories after the working directory). Without that header the bridge
uses the newest session of the directory, starting a conversation only when it has none.

A failed request says whose fault it was: `400` for a body the bridge cannot use, `403`
for a path outside the workspace or session tree, `404` for a name that does not exist,
`409` for a stale one, `413` for a payload over a cap, and `502` when the pi process
behind the request failed. The error body is always `{error}`.

#### Read

| Method | Path | Body |
| --- | --- | --- |
| GET | `/api/bootstrap` | project, workspaces, projects, session state, models, thinking levels, commands, stats, messages. Never starts a pi process: a session with no process is read from its file |
| GET | `/api/workspaces` | workspaces: `running`, `busy`, and their live `sessions[]`, plus remembered ones with `running: false` |
| GET | `/api/sessions` | project/session list read from the session directory |
| GET | `/api/state` | current state plus stats |
| GET | `/api/messages` | `?before=&limit=`: one older page of the painted session, read from its file (30 messages by default, 100 at most) |
| GET | `/api/files` | `@` completion list for the workspace (`{files, truncated}`) |
| GET | `/api/preflight` | the last startup check: `{ok, ranAt, durationMs, checks[], changes[], unmounted[]}`; `?refresh=1` runs it again |
| GET | `/api/events` | SSE: pi's session events plus the two bridge frames described below |
| GET | `/api/health` | `{ok: true}` only; the cheapest endpoint, and one of three reachable without the cookie |

#### Auth

| Method | Path | Body |
| --- | --- | --- |
| POST | `/api/auth` | `{password}`: sets the session cookie |
| GET | `/api/auth/status` | `{required, authenticated}` |
| POST | `/api/auth/logout` | drops this browser's cookie |
| POST | `/api/auth/logout-all` | rotates the cookie secret: every device is signed out |

#### Workspace

| Method | Path | Body |
| --- | --- | --- |
| POST | `/api/workspace` | `{path}`: validate the directory, add it to the sidebar, return its bootstrap (starts no process) |
| POST | `/api/workspace/register` | `{path}`: add the directory to the sidebar and start nothing |
| POST | `/api/workspace/close` | `{cwd}`: stop every process of that workspace, keep it in the list |
| POST | `/api/workspace/forget` | `{cwd}`: stop it and drop it from the list |
| POST | `/api/workspace/delete` | `{cwd, confirm: true}`: stop its processes and delete every session file under it |
| POST | `/api/workspaces/stop-all` | stops every process; conversations stay |

#### Session

| Method | Path | Body |
| --- | --- | --- |
| POST | `/api/session/new` | `{cwd}`: a new conversation with its own process |
| POST | `/api/session/open` | `{path}`: start one session's pi process (what picking a session does) |
| POST | `/api/session/stop` | `{path}`: stop that one session's process, keep the file |
| POST | `/api/session/rename` | `{path, name}` |
| POST | `/api/session/delete` | `{path}` |
| POST | `/api/session/fork` | `{dropTurns}`: copy the session up to the last `dropTurns` turns into a new one, start it, and rename the original `(已分叉)` |

#### Turn

| Method | Path | Body |
| --- | --- | --- |
| POST | `/api/prompt` | `{message, images?, files?, behavior?}` (`behavior` = `steer` \| `followUp`) |
| POST | `/api/abort` | |
| POST | `/api/queue/clear` | drops every queued steer and follow-up message (`clear_queue`) |
| POST | `/api/model` | `{provider, id}` |
| POST | `/api/thinking` | `{level}` |
| POST | `/api/compact` | |

#### Providers

| Method | Path | Body |
| --- | --- | --- |
| GET | `/api/providers` | `models.json` providers, their credential source, and `catalog`: every built-in provider |
| POST | `/api/providers` | `{id, name?, baseUrl, api, apiKey?, models[]}`: upsert one provider |
| POST | `/api/providers/remove` | `{id}`: delete it from `models.json` |
| POST | `/api/providers/key` | `{provider, key}` or `{provider, clear: true}`: write or clear an `auth.json` key |
| POST | `/api/providers/signout` | `{provider}`: delete that provider's `auth.json` entry, including OAuth logins |
| POST | `/api/providers/probe` | `{provider}`: one read-only `GET` on that provider's model list |
| POST | `/api/models/reload` | restart the session's pi so it re-reads both files; returns its bootstrap |

#### Files and dialogs

| Method | Path | Body |
| --- | --- | --- |
| POST | `/api/diff` | `{paths[]}`: unified diffs of a turn's files, plus whether they can be reverted |
| POST | `/api/revert` | `{paths[]}`: `git restore` the tracked ones |
| POST | `/api/extension-ui` | `{id, value?, confirmed?, cancelled?, session?}` |

`images` is pi's `ImageContent` minus the `type` field: `{data: <base64>, mimeType}`.
The composer downscales to a 1568px long edge before sending and forwards the base64
untouched, so what reaches the model is what you saw attached. At most eight images
per prompt; a paste with more says how many were dropped.

`files` is a list of workspace-relative paths. The bridge reads each one and appends it
to the message as `<file name="/abs/path">…</file>`, the same shape pi's CLI uses for
`@file` arguments, so the model sees one format either way. Text files are capped at
200 KB and refused if they look binary; image files are sniffed by magic bytes, sent as
image content instead, and capped at 4 MB. Paths are confined to the workspace: `..`
and symlink escapes are refused rather than read.

`/api/events` also carries two bridge frames, so several tabs cannot drift apart:
`{type: "sessions_changed", workspace}` when a session was created, renamed or deleted
(the tab refetches every workspace's list, and picks another session if the one it paints
is gone), and `{type: "workspaces_changed"}` when the process list changes (the tab
refetches it, which is also how a session running in another tab gets its dot, its spend
and its run state).

An extension dialog names the session that raised it: `pi` sends a request once, so a
`confirm` from a session the tab is not painting is still queued and answered on the
session it came from (`session` in the `/api/extension-ui` body), instead of stalling
that turn forever.

Rename goes through `set_session_name` when that session has a process, and appends a
`session_info` entry otherwise. Deleting a session stops its process first. The bridge
reads the session directory itself (`server/sessions.ts`) so it never imports
coding-agent internals.


### Layout

```text
shared/types.ts        wire contract shared by the bridge and the browser
server/               bridge: config, workspace pool, pi child process, provider and
                      key files, file listing, session listing, routes, http
web/src/api/          browser client, demo transport, view types
web/src/state/        reducer that turns pi events into turns and timeline entries,
                      plus pure helpers for tool arguments, failures and file paths
web/src/primitives/   design-system pieces (modals, dropdowns, tip layer)
web/src/features/     sidebar, telemetry bar, stream, composer, drawer, extension prompts
web/src/tokens/       design tokens and global resets
```


## Notes

- Pre-1.0 (`0.1.x`). The bridge API and `litepi.config.json` may still change between minor
  versions; conversations, workspaces and settings survive upgrades because they live in
  pi's agent directory, not in this app.
- SSE streams every workspace; the browser drops frames from workspaces it is not
  showing, so an agent running in the background cannot corrupt the painted session.
- `＋` starts the pi process before the first message, because the model and reasoning
  menus are RPC calls into that process: a new conversation you can configure, not a draft
  that unlocks only after a turn.
- Every control names itself: a lead tip (`新建会话 · Ctrl+N`) appears on hover or focus,
  hides on click, and expires after 3.5s, so a tag cannot hang over the panel its own click
  just opened.
- 编辑重发 forks instead of appending. The fork is its own session file — the header points
  back at the source through `parentSession`, the dropped turn is simply not copied — so the
  original keeps every answer it already gave and the two conversations continue apart. Only
  the source's title changes, to `(已分叉)`.
- Requests carrying a foreign `Origin` are refused, GET as well as POST, and so is a
  request addressed to a `Host` this bridge does not answer to. A script or `curl` sends
  neither, so the guard only ever stops a browser page you visit from rewriting your config.
- Markdown is sanitized with DOMPurify. A remote image in model output is shown as a
  placeholder with a link, not loaded: an image is the one thing markdown can make the
  browser fetch without a click, which would tell the sender the console is open.
- The provider table (`server/catalog.generated.ts`) is generated from pi's own provider
  definitions, which carry the display name and OAuth support, plus pi's env lookup, so a
  hint here cannot disagree with what pi reads. `pnpm run generate-catalog` rewrites it and
  `pnpm run check` fails while it is stale; the bridge still does not import pi.
- `pnpm run check` runs the type check and the provider table check (it skips that check,
  and says so, when no local pi is installed). `pnpm test` runs the vitest suite: the
  request guard and status codes, the session fence and summary cache, file inlining,
  markdown sanitizing, ANSI colour parsing, the modal focus trap, the frame coalescing
  event queue, the sidebar's project rows and its row merging for file-less sessions, the
  new-session click and the disposal of an empty one, the files-panel tree, the tip layer's
  dwell, the adaptive client's transport forwarding, the provider list against pi's model
  catalog, the session pool against a stand-in pi (one process per session, never a
  `switch_session`), the session header round trip, and the reducer that turns events into
  the transcript.

## License

MIT — see [LICENSE](LICENSE). Security model and how to report a problem:
[SECURITY.md](SECURITY.md). Contributing: [CONTRIBUTING.md](CONTRIBUTING.md).
