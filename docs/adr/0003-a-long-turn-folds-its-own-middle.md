# 0003 — Completed work folds behind an animated ellipsis

Status: accepted

## Context

A long turn can contain pages of tool calls and thinking before its answer. Even a useful summary line repeats work the reader has already watched and pushes the answer down. The one visible mark should show that completed work is available without narrating it again.

## Decision

- Every contiguous run of completed work rows becomes one centered ellipsis button. It contains no visible count or verb summary.
- While the owning turn is still streaming, the three dots hop in sequence. A completed turn leaves them still. `prefers-reduced-motion` disables the animation.
- Clicking the ellipsis reveals every row in that run. It stays open while the reader inspects it.
- A tool call in `running` or `preparing` state stays visible as its own row. It is never absorbed into the ellipsis. Live thinking also stays visible.
- Text, errors, notices and compaction seams remain in the transcript around the ellipsis; folding does not reorder or hide results.
- Older turns use the same ellipsis for their completed work, while their question, answer and seams remain visible.

## Consequences

- Completed work no longer adds an ever-growing stack of collapsed cards to the default transcript.
- A live tool keeps the row that shows its command and status, even when completed work sits immediately before or after it.
- The row builder is pure. Tests pin completed work folding, live call visibility, error retention and answer order; `ClusterRow` owns the disclosure interaction.

## What would make us revisit

A later need to show a concise summary of completed work by default, or a Pi status model that distinguishes more than preparing, running and finished calls.
