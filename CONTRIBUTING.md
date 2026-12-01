# Contributing

Thanks for looking. This is a small project with an opinionated shape; the notes below are
what keep it reviewable.

## What is where

```text
server/        the bridge: HTTP + SSE, one pi process per session, no agent logic
shared/        types both sides import (the wire contract)
web/src/       the console: React, CSS modules, no UI framework
test/          vitest; server logic runs on Node, some UI logic on jsdom
scripts/       the provider-catalog generator (reads a local pi install)
bin/           the `litepi-web` launcher (POSIX sh)
```

The bridge never imports pi. It starts `pi --mode rpc`, writes JSON lines, and translates
frames into bridge events; that boundary is why the console can upgrade without knowing pi's
internals.

## Setup

```bash
pnpm install
cp litepi.config.example.json litepi.config.json   # optional
pnpm dev:server &   # bridge on :4319
pnpm dev               # Vite on :5174, proxies /api
```

Without a bridge the UI falls back to an in-browser demo transport, which is enough for
layout work and for screenshots.

## Before you open a pull request

```bash
pnpm run typecheck   # tsc --noEmit
pnpm test           # vitest; please add a test for the behaviour you changed
pnpm run build      # the bridge serves dist/web
```

- **Behaviour changes need a test.** The suite is 300+ tests and it is the only reason a
  change this size is safe to make. A bug fix without a test that fails before it is a bug
  waiting to come back.
- **A test that exists is not a test that catches.** `pnpm probe` breaks thirteen specific
  lines — the deletion guard, the page offset, the session header, the fold sizes — and runs
  the tests that are supposed to notice. Nothing red means the behaviour is not covered, even
  if a test file names it. It edits source, so it refuses a dirty tree and restores every file
  in a `finally`; it is an audit, not part of `pnpm check`.
- **One concern per pull request.** Renames and reformatting travel alone.
- **Comments explain the decision, not the syntax.** The existing code says *why* a thing
  is done; match it.
- **Server code must stay honest about spawning.** Starting a pi process is a user action.
  Nothing in a read path (`GET /api/bootstrap`, listing sessions) may start one.

## Style

There is no formatter configured yet; match the file you are in — `server/`, `shared/`,
`test/` and root files are mostly tabs, `web/src/` is mixed, and `.editorconfig` says tabs
for source. Imports are sorted. CSS lives
in `.module.css` files next to its component, and design tokens come from
`web/src/tokens/global.css` rather than literal colours.

## Commits

Short imperative subject, an empty line, then what changed and why. `feat:`, `fix:`,
`docs:`, `refactor:`, `test:`, `chore:` prefixes are welcome but not enforced.

## License

By contributing you agree that your work is released under the MIT license in
[LICENSE](LICENSE).
