# 0004 — Settings mirrors the write path: one subject, one save

Status: accepted

## Context

The settings dialog holds seven subjects, and they do not save the same way:

- 会话 talks to the running pi process (`set_auto_compaction`, `set_steering_mode`, the session
  name) and takes effect immediately.
- API 端点 writes three leaves of the agent directory's `settings.json`, which pi reads only
  when it starts.
- 供应商与凭证 writes `models.json` and `auth.json` through the provider panel, which can restart
  the session's pi process to re-read them.
- 外观 is this browser only; 项目 is read-only; 账户 is the way out.

A single Save across that has to either keep a draft it cannot honestly hold, or claim a write
happened at a moment it did not. The console had that failure mode once: a 40-field editor over
`settings.json` that saved leaves nobody had touched.

## Decision

One subject, one save. Each pane owns its write path and states its own cost:

- A control that switches a live session saves on the spot and has no save button.
- A control that writes a file the running process will not re-read gets an explicit save and a
  sentence saying when it lands; the console marks the config stale instead of pretending a
  restart happened. A panel whose write needs a restart offers one and says so — the provider
  panel owns its own reload offer, which is why the dialog hosts that panel instead of a second
  editor.
- The save control is one shared primitive (`web/src/primitives/forms/SaveButton.tsx`) with a single
  `saveStateOf` deciding which face it shows (clean / dirty / busy / saved), so two panes cannot
  disagree about what "saved" looks like.
- Only leaves that changed are written; every key the console does not manage stays
  byte-identical in the file.

## Consequences

- No global save and no draft that spans subjects: a dirty provider row is that pane's business,
  not the sheet's.
- A new pane must answer "what does saving this cost" before it can exist — the answer is UI
  copy, not a footnote.
- `test/console/save-button.test.ts` pins the face selection; `test/bridge/settings.test.ts` and
  `test/console/providers-draft.test.ts` pin which leaves a save touches.

## What would make us revisit

pi gaining a live apply for `settings.json`, at which point the endpoint pane could save like
会话 does. Or the console writing enough of the file that a per-leaf table stops being honest.
