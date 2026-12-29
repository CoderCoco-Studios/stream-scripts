# Arrow: web-ui

The shared React interface for the pages Firebot serves, built once in `web-ui/` and embedded in each page script.

## Status

The specs for one application with Standings, Quiz and Settings sections (`WUI-021` to `WUI-030`) are drafted and await approval; no code yet.

**PARTIAL** — sampled 2026-12-17. The package, the embed build, the standings page, the quiz page and the OBS overlay exist; the services serve them and are unit-tested. The interface's own behaviour is checked by hand, not by tests.

## References

### HLD
- docs/high-level-design.md

### LLD
- docs/intent/web-ui/web-ui-design.md

### EARS
- docs/intent/web-ui/web-ui-specs.md (30 specs, `WUI-*`)

### Tests
- firebot/leaderboard/test/service.test.ts (`WUI-006` to `WUI-010`, `WUI-018`)
- firebot/quiz/test/page.test.ts (`WUI-006` to `WUI-011`)

### Docs
- site/leaderboard/standings-page.md, site/quiz/manage-page.md
- mintlify/leaderboard/standings-page.mdx, mintlify/quiz/manage-page.mdx

### Code
- web-ui/ (build in `web-ui/build.mjs`, interface in `web-ui/src/`)
- firebot/leaderboard/src/service.ts, firebot/leaderboard/src/assets.ts
- firebot/quiz/src/page.ts, firebot/quiz/src/assets.ts

## Work Required

| Area | Specs | Implemented | Gap | Deferred |
|---|---|---|---|---|
| Delivery | WUI-001 to WUI-005 | 5 | 0 | 0 |
| Serving | WUI-006 to WUI-011 | 6 | 0 | 0 |
| Behaviour | WUI-012 to WUI-020 | 3 | 6 | 0 |
| One application | WUI-021 to WUI-030 | 0 | 10 | 0 |

WUI-012 to WUI-017 are built and checked by hand in a browser, with no automated tests yet. WUI-019 and WUI-020 were checked in a browser against a stand-in server, and the routes they call are tested (LBR-019 to LBR-027).
