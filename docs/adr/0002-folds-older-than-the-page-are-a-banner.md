# 0002 — Folds older than the page are a banner, not a turn

Status: accepted

## Context

A page painted from its newest messages can hold folds that happened *before* its first turn:
the messages they replaced are not on screen and never will be without paging back.

`withCompactions` used to append those leading seams to the last turn it could see. Six folds
from six different moments drew as a ladder under the newest answer, and because the loop
unshifted into the turn, the oldest read as the most recent. A turn block is not neutral
either: it paints `#1 · 完成` from its own number and offers a copy-answer row, so a turn
holding only seams claimed a turn the conversation never had.

## Decision

Folds older than every message in hand become one leading block above the conversation, in fold
order, and that block is not a turn:

- `withCompactions` collects them into a single `Turn` with `userPrompt: ""` whose entries are
  all `kind: "compaction"`.
- `isSeamOnlyTurn` (`web/src/features/stream/InferenceStream.tsx`) recognises it: no prompt, and
  every entry is a seam.
- The transcript draws such a block as a banner (`data-seam`): no turn number, no status, no
  turn actions — only the seam line, which already counts its folds
  (`以上对话已压缩为摘要 ×6`) and lists the summaries behind a click.
- Real turns keep the numbers their page gave them; numbering is never inherited from a seam
  block.

## Consequences

- `#N` always means the N-th user message of the conversation, never the n-th thing painted.
- A page top is one line instead of half a screen of empty paper saying the same thing six
  times.
- `test/console/compaction-seams.test.ts` pins both halves: a seam-only turn is a banner, six folds are
  one row.

## What would make us revisit

A first-class seam row in `TimelineEntry` instead of piggybacking on a turn — the seam-only turn
disappears and the banner becomes a row. Or a transcript that refuses to paint a fold it cannot
page back to.
