# Arrow: web-ui

The shared React interface for the pages Firebot serves, built once in `web-ui/` and embedded in each page script.

## Status

**PARTIAL** — sampled 2026-12-17. The package, the embed build and the standings page exist; the service serves them and is unit-tested. The interface's own behaviour is checked by hand, not by tests. The quiz page and the OBS overlay are not moved yet.

## References

### HLD
- docs/high-level-design.md

### LLD
- docs/intent/web-ui/web-ui-design.md

### EARS
- docs/intent/web-ui/web-ui-specs.md (18 specs, `WUI-*`)

### Tests
- firebot/leaderboard/test/service.test.ts (`WUI-006` to `WUI-010`)

### Docs
- site/leaderboard/standings-page.md
- mintlify/leaderboard/standings-page.mdx

### Code
- web-ui/ (build in `web-ui/build.mjs`, interface in `web-ui/src/`)
- firebot/leaderboard/src/service.ts, firebot/leaderboard/src/assets.ts

## Work Required

| Area | Specs | Implemented | Gap | Deferred |
|---|---|---|---|---|
| Delivery | WUI-001 to WUI-005 | 5 | 0 | 0 |
| Serving | WUI-006 to WUI-011 | 5 | 1 | 0 |
| Behaviour | WUI-012 to WUI-018 | 0 | 7 | 0 |

WUI-012 to WUI-016 are built on the standings page and untested. WUI-011 and WUI-017 wait for the quiz page, WUI-018 for the overlay.
