# Changelog

All notable changes are listed here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and this project uses
[semantic versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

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
- 300+ tests; `npm run check` also verifies the generated provider catalog is current.
