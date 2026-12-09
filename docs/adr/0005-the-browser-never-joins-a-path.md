# 0005 — The browser never joins a path; the bridge lists its own filesystem

Status: accepted

## Context

The bridge runs on the operator's machine; the console runs in a browser that may be on a
phone, on another OS, or both. 添加项目 used to ask for a typed path, which meant knowing an
absolute path from memory — and the bridge is the only side that knows what its filesystem
looks like.

Joining path segments in the browser cannot work. Windows gets `\`, POSIX gets `/`, and a
`C:\Projects` row that travelled as a string and came back joined with `/` names a different
place. Nothing in the browser knows which separator is right, and it must not guess.

## Decision

The bridge answers with paths it built itself, and the browser uses them verbatim.

- `GET /api/fs` (`server/workspace/fs-browse.ts`) returns absolute paths built with *this host's*
  separator: the listing's path, each entry's `path`, the `parent` for 上级, and one `roots`
  chip per starting point — home first, then the media and mount directories that exist on
  this host (`/media/<user>`, `/run/media/<user>`, `/mnt`, `/Volumes`), or one per drive
  letter on Windows. Directories only, never file contents, capped at 2000 entries.
- An empty request path means the host's home. A leading `~` is expanded **on the bridge**. A
  relative path is refused rather than resolved, because it would mean whatever directory the
  bridge happened to start in.
- `web/src/features/sidebar/dialogs/DirectoryPicker.tsx` never composes a path: `parent`, `roots` and
  each entry's `path` go back exactly as received. A display name is a last-segment shortening
  for a label, never a path.
- A directory the bridge cannot read is a line in `problems`, not a failed request: the rest of
  the listing is still useful. The same distrust covers a project file read, which resolves the
  real path on the bridge first so a symlink cannot reach outside the project.

## Consequences

- One implementation of "what does this host's filesystem look like", in the only process that
  can answer it. A browser bug can produce a wrong request, never a wrong path.
- Cross-platform behaviour is testable on one machine: `test/bridge/fs-browse.test.ts` drives the
  Windows branch (drive letters, backslashes) from a Linux host by intercepting `stat` and
  `readdir`; `test/console/directory-picker.test.ts` covers the only path-shaped code the browser has —
  filtering rows it already holds.

## What would make us revisit

The console needing a path that did not come from a listing — a `cwd` read out of a session
header, say. That does not loosen the rule: the bridge then sends the display name beside the
path. It would only change if bridge and browser were guaranteed to share a host, and the phone
case is why they are not.
