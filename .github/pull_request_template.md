## What this changes

<!-- One or two sentences. Link the issue it closes, if any. -->

## Why

<!-- The behaviour that was wrong, or the one you need. -->

## Checks

- [ ] `npm run typecheck`
- [ ] `npm test` (and a new test for a behaviour change)
- [ ] `npm run build`
- [ ] No read path (`GET /api/bootstrap`, session listing) starts a pi process
- [ ] Did not commit `litepi.config.json` (it is ignored, and stays out)
