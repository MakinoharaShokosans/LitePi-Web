# LitePi-Web

[English](README.md) · [中文](README.zh-CN.md)

[![CI](https://github.com/MakinoharaShokosans/LitePi-Web/actions/workflows/ci.yml/badge.svg)](https://github.com/MakinoharaShokosans/LitePi-Web/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node](https://img.shields.io/badge/node-%E2%89%A522.18-informational.svg)](package.json)

A browser console for the **pi** coding agent: it drives real `pi --mode rpc` processes
through a small HTTP bridge and paints what they do as an engineering instrument.

![The console on a live session: tool calls folded into single rows, the project tree open in the right drawer](docs/screenshot.png)

_One session working through a long task: a row per tool call with its duration, the
thinking that led to it folded away, 项目目录 open on the right._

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

## Install

- **Node ≥ 22.18** — the bridge is TypeScript run directly by Node (native type stripping),
  so the server has no build step. Node 20 fails on syntax.
- **pi installed and configured** — `pi` on `PATH` (or `LITEPI_PI_BIN`), an agent directory
  at `~/.pi/agent` (or `PI_CODING_AGENT_DIR`), and at least one provider key. Built and
  tested against `@earendil-works/pi-coding-agent` 1.7.0.
- Nothing else: four runtime dependencies (react, react-dom, marked, dompurify).

```bash
pnpm install                                       # pnpm-lock.yaml is the source of truth
cp litepi.config.example.json litepi.config.json   # optional: the defaults already work
pnpm run build                                     # dist/web
pnpm start                                         # bridge + built UI on http://127.0.0.1:4319
./bin/litepi-web doctor                            # startup check: reports, starts nothing
```

`litepi.config.json` holds `host`, `port`, `password` and three behaviour switches; the
example listens on loopback with no password and is gitignored, because with a password in
it the file is a secret. A one-off run lets the environment win instead:
`LITEPI_HOST=0.0.0.0 LITEPI_PASSWORD=... pnpm start`.

### Password

A bridge on `0.0.0.0` must have one — it holds your shell and your provider keys, so
`litepi-web` refuses to start on a wildcard address without it. Four to eight letters and
digits (a phone keyboard has to survive it); the browser asks once and keeps a cookie for 30
days. Open the console from your phone only over Tailscale or behind TLS: the password
crosses plain HTTP.

### Development

```bash
pnpm dev      # bridge on :4319 and Vite on :5174, together
pnpm test     # vitest
pnpm run check # type check + provider table is current
```

Without a bridge the UI falls back to an in-browser demo transport, and the top bar says
`DEMO TRANSPORT`.

## The console

**Sessions and processes.** One pi process per session file. Switching sessions only changes
which process the view talks to, so nothing is aborted and nothing is re-read from disk; the
bridge never sends pi's `switch_session`. Two sessions of one directory share nothing but the
directory, so both can run at once. A session running elsewhere spins on its own row, a
finished one keeps a dot until you open it. Idle sessions are stopped after an hour and
restart from their file on the next click.

**New conversations start with the click.** `＋`, `Ctrl+N` or `/new` starts pi before the
first message, so the model and reasoning menus work immediately instead of after a turn.
Leaving an empty conversation deletes it (`丢弃这个空会话` does the same without leaving) —
unless a turn, a queued message or a compaction is in flight.

**Composer.** `Enter` sends, `Shift+Enter` adds a line, `Esc` stops a running turn after a
second press. Model and reasoning sit at the left; `＋` opens a text menu (附加图片 /
引用工作区文件 / 快捷指令 / 压缩上下文) rather than sending. `/` completes pi's commands and
skills, `@` completes file paths — `Tab` inserts the reference as text, `Shift+Tab` inlines
the file's contents. While a turn runs, a prompt is either inserted immediately or queued
for the end of the turn.

**Transcript.** One block per turn: what you asked, what pi did, what it answered. Read-only
tool calls fold into a single row; `edit` shows a diff, `bash` its command, exit status and
output; failures are cards with a retry on them. Compactions leave a seam you can open. The
column is 70% of the panel and centred, the width the composer and code blocks share.

**Right drawer.** Two read-only panels, one button each in the top bar: 会话检视 (`Ctrl+I`)
with the session id, log path, token breakdown and context meter, and 项目目录 with the
workspace tree — a click appends the file's `@path` to the composer.

![The session panel: id and log path with copy buttons, a context meter, token breakdown](docs/drawer-session.png)

More screenshots: [项目目录](docs/drawer-files.png) · [a phone](docs/narrow.png).

**Settings.** 设置 sits at the bottom of the sidebar (`Ctrl+,`) and opens a rail, one subject
per row, because what a save costs differs by subject and the console should not imply
otherwise:

- **会话** — the general switches a running pi takes on the spot: auto-compaction and both
  queue modes. No restart. Renaming a session is not here: the name is a label on a row, so
  it is renamed on that row.
- **Skills** — every skill pi would advertise here, as one list: the agent directory,
  `~/.agents` and the project, each row with the description it routes on and a badge for
  where it came from. A row opens `SKILL.md` in a dialog. A skill pi would skip says why;
  no skills at all leaves an icon and a sentence in the middle of the pane.
- **MCP** — the servers `mcp.json` declares, also one list: loaded or blocked, and which
  transport. A row opens the exact command it runs, and the trust decision that decides
  whether it starts.
- **API 端点** — the default model (provider, model, thinking level, written to
  `settings.json`) and the providers themselves: `models.json` and `auth.json`, keys
  write-only.
- **外观** — paper or blueprint, this browser only.
- **项目** — what the directory carries (`.pi` files, MCP declarations, prompt files) and
  what project trust decides about it. Read-only.
- **账户** — whether the bridge wants a password, and the door out.

![The settings dialog: the rail on the left, and Skills as one list](docs/settings.png)

**Keyboard.** `Ctrl+B` sidebar, `Ctrl+I` session panel, `Ctrl+N` new session, `Ctrl+K`
sidebar search, `Ctrl+,` settings, `Esc` stop (twice). Below 1100px the sidebar becomes a drawer and the right
drawer an overlay; below 700px the top bar drops to glyphs, so four controls fit on one row.

**Adding a project.** 添加项目 opens a directory browser instead of asking for a path: the
bridge lists its own filesystem, so the panel works the same on Fedora (`/`, home, `/media`
and `/run/media` mounts) and on Windows (one chip per drive letter), with `~`, `..` via 上级,
and a filter. Nothing is joined in the browser — every path shown was built by the bridge,
which is why a `C:\Projects` row cannot become `/Projects` in transit. Typing or pasting a
path still works, and 已有会话的项目 still lists what pi has run here before.

## The bridge

### Providers and keys

The plug button edits the two files pi reads for model access: `models.json` (providers with
`baseUrl`, `api`, `models[]`) and `auth.json` (the keys `pi auth login` stores). Keys are
write-only — the bridge never sends one back, only where it came from. Saving restarts the
workspace's pi, since pi reads those files at startup; a turn in progress makes the panel
offer 重载 pi instead and say why. 测试连接 sends one read-only `GET` at the provider's model
list, so a wrong URL cannot cost money.

The same panel reaches the rest of `models.json`: `headers` (names are read back, values are
write-only), `compat`, `authHeader`, `oauth: "radius"`, per-model `cost` and `samplingParams`,
and `modelOverrides` for models pi already ships — merged field by field, so an override that
names only `cost.input` keeps the model's other prices.

### Startup check

Before it listens, the bridge checks the machine it is about to run on: Node, the `pi` binary,
the agent directory and its `sessions/`, the syntax of the five files pi reads, the built UI,
free disk space (under 200 MB warns), the cookie secret, and the projects on disk. It quietly
removes a project whose directory is gone but whose parent still exists — its session folders
are **moved** to `<agentDir>/litepi-web/trash/<timestamp>/` beside a `manifest.json`, never
deleted. `litepi-web doctor` prints the same report and the changes the next start would make.

### Configuration

| Variable | Default | Meaning |
| --- | --- | --- |
| `LITEPI_HOST` | `127.0.0.1` | bridge bind address |
| `LITEPI_PORT` | `4319` | bridge port |
| `LITEPI_CWD` | `process.cwd()` | workspace opened first, and the default for requests without `cwd` |
| `LITEPI_PI_BIN` | `pi` | pi executable |
| `LITEPI_PI_ARGS` | empty | extra args before the per-session `--session <file>` and `--mode rpc` |
| `LITEPI_PASSWORD` | from the file | login password; required when `host` is a wildcard address |
| `LITEPI_STARTUP_OPEN` | `0` | `1` starts the resumed workspace's pi process at boot |
| `LITEPI_IDLE_TIMEOUT_MS` | `3600000` | idle budget before a process is stopped; `0` never reclaims |
| `LITEPI_OPEN` | `0` | `1` makes `bin/litepi-web` open the URL in a browser |
| `LITEPI_ALLOW_ORIGINS` | empty | extra allowed origins, comma-separated (`pnpm dev` sets the Vite one) |
| `PI_CODING_AGENT_DIR` | `~/.pi/agent` | where sessions are listed from |
| `LITEPI_STATE_FILE` | `<agentDir>/litepi-web/workspaces.json` | remembered workspaces and the last active one |

A `litepi.config.json` that is not valid JSON is fatal — the bridge stops rather than run
every setting at its default. A wrong value or an unknown key only warns, naming the key.

### API

Everything under `/api` is JSON except `/api/events`, which is SSE and carries pi's session
events tagged with the `workspace` and `session` they came from. A request names its
workspace (`?cwd=` on GET, `cwd` in the body on POST) and its session (the `X-Pi-Session`
header, percent-encoded), and a session id is a file path. Errors are `{error}` with the
status that explains them: `400` unusable body, `403` path outside the workspace, `404`
missing, `409` stale, `413` over a limit, `502` pi failed behind it.

`/api/bootstrap` · `/api/state` · `/api/messages` · `/api/files` · `/api/preflight` ·
`/api/workspaces` · `/api/sessions` · `/api/auth` · `/api/session/{new,open,stop,rename,delete,fork}` ·
`/api/workspace/{close,forget,delete}` · `/api/prompt` · `/api/abort` · `/api/queue/clear` ·
`/api/model` · `/api/thinking` · `/api/compact` · `/api/providers{,/key,/probe,/remove,signout}` ·
`/api/models/reload` · `/api/diff` · `/api/revert`

The route table is `server/routes.ts`; the wire contract is `shared/types.ts`, which is the
file both halves import, so the browser cannot disagree with the bridge.

### Layout

```text
shared/types.ts        the contract, naming the modules under shared/types/
server/                config, workspace pool, pi child process, provider and key files,
                       file listing, session listing, routes, http
web/src/api/           browser client, demo transport, view types
web/src/state/         reducer that turns pi events into turns and timeline entries
web/src/primitives/    design-system pieces (modals, dropdowns, tip layer)
web/src/features/      sidebar, telemetry bar, stream, composer, drawer, extension prompts
web/src/tokens/        design tokens and global resets
```

`docs/architecture.md` is the longer version: the three layers and the one-way rule between
them, the boundary check that enforces it, where a new endpoint, event, settings pane or
provider field belongs, and the invariants worth breaking a build over. The decisions that
look arbitrary without their reason are in `docs/adr/`.

## Notes

- Pre-1.0 (`0.1.x`). The bridge API and `litepi.config.json` may still change between minor
  versions; conversations, workspaces and settings survive upgrades because they live in
  pi's agent directory, not in this app.
- SSE streams every workspace; the browser drops frames from sessions it is not showing, so
  an agent running in the background cannot corrupt the painted one.
- Every control names itself: a lead tip (`新建会话 · Ctrl+N`) appears on hover or focus,
  hides on click, and expires after 3.5s.
- Markdown is sanitized with DOMPurify. A remote image in model output is shown as a
  placeholder with a link, not loaded: an image is the one thing markdown can make the
  browser fetch without a click.
- Requests with a foreign `Origin`, or addressed to a `Host` this bridge does not answer to,
  are refused. A script or `curl` sends neither, so the guard only stops a page you visit.

## License

MIT — see [LICENSE](LICENSE). Security model and how to report a problem:
[SECURITY.md](SECURITY.md). Contributing: [CONTRIBUTING.md](CONTRIBUTING.md).
