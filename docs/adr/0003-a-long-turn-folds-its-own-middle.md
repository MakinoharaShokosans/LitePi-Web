# 0003 — A long turn folds its own middle, measured in rows not steps

Status: accepted

## Context

A turn that thinks and runs bash for ten minutes paints a screen of cards for three lines of
prose. A tool card is worth opening while it is the newest thing happening, and worth nothing
once five more arrived; the transcript had no ceiling on that, so the answer sat a screen and a
half below the last thing it said.

One grouper already sits above this: consecutive read-only calls (`read`, `grep`, `glob`,
`find`, `ls`, `search`) collapse into a single row, because eight reads are already one line.

## Decision

The row builder (`web/src/features/stream/turn/rows.ts`) folds the middle of a run of *work* rows
and keeps the newest five:

- `CLUSTER_KEEP = 5` rows stay on screen; `CLUSTER_MIN = 7`, so a run only folds when folding it
  saves more than it costs.
- **Measured in rows, not in steps.** A folded run of twelve reads is already one row; folding
  one line saves nothing, and counting it by tool calls would fold a turn that looks short.
- Work is a read group, a thinking entry, a tool card or a bash entry. Never folded: text,
  errors, notices, compaction seams — those are the results, and a result is never in the way.
- Failures are counted on the folded line (`N 次失败`), not pulled back into view: fewer cards
  was the request, not a shorter list of problems. The line names what the run consisted of by
  verb (`思考 41 · 执行 18 · 编辑 9`), because "118 步" says how busy it was, not what it did.
- Opening the line renders the whole run and does not re-close: a reader who opened it is
  auditing, and folding the block back under them would be the opposite of help.

## Consequences

- A turn's painted length is bounded by its newest five working rows plus its results, however
  long the run was.
- The fold is pure, so `test/console/step-cluster.test.ts` drives it with no renderer. Counts are
  derived from rows, so a change to the read grouper changes the cluster's arithmetic with it.

## What would make us revisit

Runs that commonly interleave prose with work, where the fold would cut a paragraph away from
the sentence it introduces. Or per-step metadata from pi — cost, duration, files touched — that
summarises a run better than verb counts.
