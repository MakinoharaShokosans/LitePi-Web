# LitePi-Web

[English](README.md) · [中文](README.zh-CN.md)

A browser console for the **pi** coding agent. One real `pi --mode rpc` process per
conversation, so a turn keeps running while you read another one — on a laptop, or on the
phone in your pocket. Nothing is hosted for you: you start the bridge.

[![CI](https://github.com/MakinoharaShokosans/LitePi-Web/actions/workflows/ci.yml/badge.svg)](https://github.com/MakinoharaShokosans/LitePi-Web/actions/workflows/ci.yml)
[![Demo](https://img.shields.io/badge/demo-open_in_browser-2b6cb0.svg)](https://makinoharashokosans.github.io/LitePi-Web/)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node](https://img.shields.io/badge/node-%E2%89%A522.22-informational.svg)](package.json)
[![Tests](https://img.shields.io/badge/tests-1306-brightgreen.svg)](test/)

![The console on a live session: tool calls folded into single rows, the project tree open in the right drawer](docs/screenshot.png)

_One session working through a long task: a row per tool call with its duration, the thinking
that led to it folded away, 项目目录 open on the right. The link above runs the same console on a
scripted session, so you can click through it before installing anything._

## Try it

- **[Open the demo →](https://makinoharashokosans.github.io/LitePi-Web/)** — nothing to
  install. It is this console built with one fixture transport: the transcript, the tool
  cards, folding, the settings rail and the drawers are real, the answers are scripted and the
  strip at the top says so.
- **Against your own pi** — three commands, below.

## Why this exists

The TUI is one conversation in one terminal. This is for everything that does not fit in that
window:

- **A process per conversation.** Switching sessions only changes which `pi --mode rpc`
  process the view talks to, so a turn in progress is never aborted and nothing is re-read
  from disk. Two sessions of one project share the directory and nothing else.
- **Not a fork.** The bridge never reimplements the agent: models, tools, skills, MCP servers
  and provider keys are whatever your pi install already has. It reads the same
  `settings.json`, `models.json` and `auth.json` pi reads, and sends pi's own session events
  to the browser.
- **Built for tool output, not for chatting.** Read-only calls fold into one row, `edit` shows
  a diff, `bash` its command and exit status, long output scrolls in a bounded box, ANSI
  becomes readable colour, and a failure is a card with the next action on it.

| | pi's TUI | LitePi-Web |
| --- | --- | --- |
| several conversations at once | one per terminal | each with its own process, one click apart |
| from a phone | — | yes (put it behind Tailscale or TLS; the password crosses plain HTTP) |
| reading a session you are not in | another terminal | the sidebar, over pi's session directory |
| long conversation | scroll | oldest turns fold behind one card, open in a click |
| provider keys, skills, MCP | the files on disk | a dialog; keys are write-only |
| what you must install | pi | pi, and Node ≥ 22.22 |

## Install

**Requirements.** Node ≥ 22.22 (the bridge is TypeScript run directly by Node — no build step
for the server) and a working `pi` install: `pi` on `PATH`, an agent directory at
`~/.pi/agent`, at least one provider. Built and tested against
`@earendil-works/pi-coding-agent` 1.7.0. Runtime dependencies: four (`react`, `react-dom`,
`marked`, `dompurify`).

```bash
pnpm install                                       # pnpm-lock.yaml is the source of truth
pnpm newstart                                      # build, then serve: bridge + UI on :4319
pnpm run build                                     # dist/web only
pnpm start                                         # serve an existing dist/web
./bin/litepi-web doctor                            # startup check: reports, starts nothing
```

`cp litepi.config.example.json litepi.config.json` if you want `host`, `port`, `password` and
three behaviour switches in a file instead of the environment — the example listens on
loopback with no password, and is gitignored because with a password in it the file is a
secret. A one-off run lets the environment win:
`LITEPI_HOST=0.0.0.0 LITEPI_PASSWORD=... pnpm start`.

**Password.** A bridge on `0.0.0.0` must have one — it holds your shell and your provider
keys, so `litepi-web` refuses to start on a wildcard address without it. Four to eight letters
and digits (a phone keyboard has to survive it); the browser asks once and keeps a cookie for
30 days.

**From a phone or another machine:** open the console from the device, never the other way
round. Over Tailscale, or behind a reverse proxy with TLS — the password crosses plain HTTP,
and a bridge on your LAN is only as private as your LAN.

**Deployment from source (no package or archive).** GitHub contains the source; `dist/` and `node_modules/` are intentionally ignored. On the target machine, install the prerequisites and build locally:

```bash
# 1. Install Node.js 22.22.2+ and pnpm 12.9.1 (Corepack can provide pnpm)
corepack enable

# 2. Install pi and configure at least one provider using pi's normal setup
#    Confirm that `pi --mode rpc` can run and that ~/.pi/agent exists.

# 3. Clone the source onto the machine that will host the bridge
git clone https://github.com/MakinoharaShokosans/LitePi-Web.git
cd LitePi-Web
pnpm install --frozen-lockfile

# 4. Build the browser UI from source, then start the Node bridge
pnpm run build
pnpm start
```

Open `http://127.0.0.1:4319`. Keep the terminal open while using the console. `pnpm start` serves the locally generated `dist/web`; it does not fetch a release bundle. For a one-command build and start use `pnpm newstart`. To check prerequisites without starting the service run `./bin/litepi-web doctor`. The bridge prints the URL only after its HTTP listener is ready; startup checks and Pi process status are reported separately. Pi starts on demand by default.

**Configuration.** Optionally copy the tracked example file before editing it:

```bash
cp litepi.config.example.json litepi.config.json
```

The config file is read from the repository root. It supports `host`, `port`, `password`, `startup.openSession`, `session.idleTimeoutMs`, and `allowOrigins`. Environment variables override file values. Example local-only configuration needs no password. For a remote bind, set a 4–8 character alphanumeric password and use a trusted private network or TLS reverse proxy:

```bash
LITEPI_HOST=0.0.0.0 LITEPI_PASSWORD=Abcd12 pnpm start
```

Do not expose the bridge directly to the public internet: the browser password is sent over HTTP unless TLS is provided in front. Preserve streaming responses through a reverse proxy (disable response buffering for `/api/events`); do not cache `/api` responses. Bind to loopback and let Tailscale or the TLS proxy provide remote access where possible. Useful overrides include `LITEPI_PORT`, `LITEPI_CWD`, `LITEPI_PI_BIN`, `PI_CODING_AGENT_DIR`, and `LITEPI_STATE_FILE`; the full table below documents the settings.

**Keep it running.** For a personal machine, run `pnpm start` in a terminal or a `tmux` session. For a server, use your OS service manager (for example systemd) to run the same source checkout: set the service working directory to the repository, run `pnpm start` as the account that owns the pi agent directory, and provide any required environment variables through the manager's protected environment mechanism. Build with `pnpm run build` after pulling source updates, then restart the service. Do not run the service as root and do not commit `litepi.config.json`, `.env` files, pi credentials, session data, or the locally generated `dist/` directory.

**Development and verification.** `pnpm dev` runs Vite and the bridge with live source updates; open `http://127.0.0.1:5174`. `pnpm test`, `pnpm run check`, and `pnpm run build` verify tests, boundaries/catalog/types, and the production UI respectively. The demo on GitHub Pages is a separate static demo build; it cannot connect to your local bridge.

## The console

<details>
<summary><b>Sessions and processes</b></summary>

One pi process per session file. Switching sessions only changes which process the view talks
to, so nothing is aborted and nothing is re-read from disk; the bridge never sends pi's
`switch_session`. A session running elsewhere spins on its own row, a finished one keeps a dot
until you open it. Idle sessions are stopped after an hour and restart from their file on the
next click.

`＋`, `Ctrl+N` or `/new` starts pi before the first message, so the model and reasoning menus
work immediately instead of after a turn. Nothing else starts it: loading the console, switching
projects, logging in and deleting a conversation all paint what is on disk, and the first prompt
starts pi for you — or the row's own click, when you want the menus first. Leaving an empty
conversation deletes it unless a turn, a queued message or a compaction is in flight; deleting
the one on screen leaves its project open with nothing in it, instead of starting the next one.
</details>

<details>
<summary><b>The transcript</b></summary>

One block per turn: what you asked, what pi did, what it answered. Read-only tool calls fold
into a single row; `edit` shows a diff, `bash` its command, exit status and output; failures
are cards with a retry on them.

Two folds, at two scales. A long run of work keeps its newest five steps and puts the rest
behind one card (`共 48 步 · 思考 24 · 执行 24`), because the cards are what you scroll past.
And a conversation longer than four turns keeps its newest three whole, with everything older
behind one card that names its range — `以上 3 轮已收拢 #1–#3` — and its own node on the rail,
so a folded conversation is never silently recounted. Seams left by compaction are drawn where
the fold happened, one line per run of folds, and are never folded away themselves.

The column is 70% of the panel and centred, the width the composer and code blocks share.
</details>

<details>
<summary><b>The composer</b></summary>

`Enter` sends, `Shift+Enter` adds a line, `Esc` stops a running turn after a second press.
Model and reasoning sit at the left; `＋` opens a text menu (附加图片 / 引用工作区文件 /
快捷指令 / 压缩上下文) rather than sending. `/` completes pi's commands and skills, `@`
completes file paths — `Tab` inserts the reference as text, `Shift+Tab` inlines the file's
contents. While a turn runs, a prompt is either inserted immediately or queued for the end of
the turn.

Between a send and pi's first frame the list says so itself: a dashed thread and
`正在准备这一轮… 0.4s` under the last turn, because the gap otherwise reads as a stop.
</details>

<details>
<summary><b>Drawers, settings, keyboard</b></summary>

Two read-only panels, one button each in the top bar: 会话检视 (`Ctrl+I`) with the session id,
log path, token breakdown and context meter, and 项目目录 with the workspace tree — a click
appends the file's `@path` to the composer. On desktop the sidebar and workspace tree open by default.
The tree toolbar can copy the workspace root or open it in the file manager on the machine running
the Bridge, not on a remote browser's machine. Opening requires a desktop session on the Bridge host.

设置 (`Ctrl+,`) opens a rail, one subject per row, because what a save costs differs by
subject: **会话** (the switches a running pi takes on the spot), **Skills** and **MCP** (one
list each — every skill pi would advertise with the description it routes on, and every server
`mcp.json` declares with the trust decision behind it; a row opens the file or the exact
command), **API 端点** (the default model, and the providers themselves), **外观**, **项目**,
**账户**.

Keys `Ctrl+B` sidebar · `Ctrl+I` session panel · `Ctrl+N` new session · `Ctrl+K` search ·
`Ctrl+,` settings · `Esc` stop (twice). Below 1100px the sidebar becomes a drawer and the right
drawer an overlay; below 700px the top bar drops to glyphs, so four controls fit on one row.

![The settings dialog: the rail on the left, and Skills as one list](docs/settings.png)
More: [项目目录](docs/drawer-files.png) · [会话检视](docs/drawer-session.png) ·
[a phone](docs/narrow.png).
</details>

## The bridge

<details>
<summary><b>How the two halves talk</b></summary>

```text
browser ──HTTP + SSE──> bridge (node) ──JSONL on stdio──> pi --mode rpc (one per session)
```

Everything under `/api` is JSON except `/api/events`, which is SSE and carries pi's session
events tagged with the `workspace` and `session` they came from — every tab receives every
frame and drops the ones it is not painting, so an agent running in the background cannot
corrupt the transcript in front of you. A request names its workspace (`?cwd=` on GET, `cwd` in
the body on POST) and its session (the `X-Pi-Session` header, percent-encoded); a session id is
a file path. Errors are `{error}` with the status that explains them: `400` unusable body, `403`
path outside the workspace, `404` missing, `409` stale, `413` over a limit, `502` pi failed
behind it.

`/api/bootstrap` · `/api/state` · `/api/messages` · `/api/files` · `/api/fs/open` · `/api/preflight` ·
`/api/workspaces` · `/api/sessions` · `/api/auth` · `/api/session/{new,open,stop,rename,delete,fork}` ·
`/api/workspace/{close,forget,delete}` · `/api/prompt` · `/api/abort` · `/api/queue/clear` ·
`/api/model` · `/api/thinking` · `/api/compact` · `/api/providers{,/key,/probe,/remove,signout}` ·
`/api/models/reload` · `/api/diff` · `/api/revert`

The route table is `server/http/routes.ts`; the wire contract is `shared/types.ts`, the one file
both halves import, so the browser cannot disagree with the bridge.
</details>

<details>
<summary><b>Providers and keys</b></summary>

The plug button edits the two files pi reads for model access: `models.json` (providers with
`baseUrl`, `api`, `models[]`) and `auth.json` (the keys `pi auth login` stores). Keys are
write-only — the bridge never sends one back, only where it came from. Saving restarts the
workspace's pi, since pi reads those files at startup; a turn in progress makes the panel offer
重载 pi instead and say why. 测试连接 sends one read-only `GET` at the provider's model list,
so a wrong URL cannot cost money.

The same panel reaches the rest of `models.json`: `headers` (names read back, values write-only),
`compat`, `authHeader`, `oauth: "radius"`, per-model `cost` and `samplingParams`, and
`modelOverrides` for models pi already ships — merged field by field, so an override that names
only `cost.input` keeps the model's other prices.
</details>

<details>
<summary><b>Startup check, configuration, security</b></summary>

Before it listens, the bridge checks the machine it is about to run on: Node, the `pi` binary,
the agent directory and its `sessions/`, the syntax of the five files pi reads, the built UI,
free disk space (under 200 MB warns), the cookie secret and the remembered projects. A project
whose directory is gone but whose parent still exists is dropped, and its session folders are
**moved** to `<agentDir>/litepi-web/trash/<timestamp>/` beside a `manifest.json` — never
deleted. `litepi-web doctor` prints the same report.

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

The Bridge writes a fresh `startup.log` next to its state file on each launch
(default: `~/.pi/agent/litepi-web/startup.log`). It asynchronously records startup checks,
API outcomes, and Pi process/RPC timing as JSON lines for that run only. It does not record
request bodies, prompts, credentials, or raw Pi output. `doctor` does not replace the log.

A `litepi.config.json` that is not valid JSON is fatal — the bridge stops rather than run every
setting at its default. A wrong value or an unknown key only warns, naming the key.

Markdown is sanitized with DOMPurify; a remote image in model output is shown as a placeholder
with a link, not loaded, because an image is the one thing markdown can make the browser fetch
without a click. Requests with a foreign `Origin`, or addressed to a `Host` this bridge does not
answer to, are refused — a script or `curl` sends neither, so the guard only stops a page you
visit.
</details>

## Engineering

The numbers in this repo are checks, not claims:

- **105 test files** (`pnpm test`), covering the reducer's transitions, the wire contract,
  session paging off disk and the round trip back through the console, seam placement, both
  folds, whose frames may change the transcript, the DOM a turn is actually drawn as, and the
  class names every stylesheet must define.
- **Maximum file length 472 lines.** A dependency-free script in `pnpm run check` refuses a file
  over 500 lines, warns over 400, and will not let a grandfathered file grow — the ratchet only
  shrinks. Nine files of a thousand lines came down to none.
- **Four runtime dependencies**, one of them a markdown sanitiser.
- **Boundaries are a gate.** `scripts/check-boundaries.mjs` fails the build if the browser
  imports the server, the server imports the browser, a feature imports another feature, or a
  state reducer imports React. There is no linter: one script, no dependency tree, and the rules
  that matter are the ones that can break the layering.
- **Decisions with reasons.** `docs/architecture.md` is the map;
  [`docs/adr/`](docs/adr/) holds the five choices that look arbitrary without their reason.
- **CI** runs type check, tests and build on Node 22.22 and 24, on every push and PR.

## Notes

- Pre-1.0 (`0.1.x`). The bridge API and `litepi.config.json` may still change between minor
  versions; conversations, workspaces and settings survive upgrades because they live in pi's
  agent directory, not in this app.
- Unofficial. Not affiliated with or endorsed by the pi authors.
- UI copy is Chinese today; the code, the comments and this file are English.
- Every control names itself: a lead tip (`新建会话 · Ctrl+N`) appears on hover or focus, hides
  on click and expires after 3.5 seconds.

## License

MIT — see [LICENSE](LICENSE). Security model and how to report a problem:
[SECURITY.md](SECURITY.md). Contributing: [CONTRIBUTING.md](CONTRIBUTING.md).
