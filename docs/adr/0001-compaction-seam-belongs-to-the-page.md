# 0001 — The compaction seam belongs to the page that holds the message after it

Status: accepted

## Context

pi folds a conversation by writing a compaction entry into the session file, carrying the index
of the message it cut at (`boundary`), the summary and a token count. The console never holds a
whole session: it paints one page, read from the file (`transcriptPage`, `GET /api/messages`).

The first version admitted *every* seam in the file to the newest page whenever that page
reached the end of the transcript. Six folds from six different moments arrived on a page that
held almost none of their messages, with nowhere to draw them but the one turn it could see.

## Decision

A seam rides the page that holds the message following it. `transcriptPage` admits a compaction
only when

- `boundary >= start` — the fold did not happen before this page's first message;
- `boundary < end`, or the page reaches the end of the transcript and `boundary === total` —
  the fold that swallowed the tail can only be drawn by the page that reaches the end.

`boundary === start` counts as riding along: that fold sits immediately above the page's first
message and explains why the conversation starts mid-thought.

On the client, `withCompactions` (`web/src/state/transcript/wire.ts`) puts each admitted seam on the last
turn written at or before it (`startedAt <= compaction.at`), in fold order.

## Consequences

- A seam always has something to explain, because the messages it replaced are on the page.
- Paging backwards cannot duplicate one: each page admits it from one side only.
- The rule lives in the bridge, next to the data. `test/bridge/sessions.test.ts` pins the page
  boundaries, `test/console/compaction-seams.test.ts` the client half.

## What would make us revisit

pi changing the entry format (no `boundary`, or a boundary that is not a message index); or the
console painting a whole conversation at once, which makes the paging branch dead code.
