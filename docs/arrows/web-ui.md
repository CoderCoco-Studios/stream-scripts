# Arrow: web-ui

The shared React interface for the pages Firebot serves, built once in `web-ui/` and embedded in each page script.

## Status

The application with Standings, Quiz and Settings sections (`WUI-021` to `WUI-030`) is built and served by the leaderboard service; the quiz script serves data and changes only. Its behaviour in the browser (`WUI-021`, `WUI-023`, `WUI-024`, `WUI-027`) was checked by hand against a stand-in server; the routing rule, the serving, the redirects and the sidebar page are tested.

**PARTIAL** — sampled 2026-12-17. The package, the embed build, the standings page, the quiz page and the OBS overlay exist; the services serve them and are unit-tested. The interface's own behaviour is checked by hand, not by tests.

## References

### HLD
- docs/high-level-design.md

### LLD
- docs/intent/web-ui/web-ui-design.md

### EARS
- docs/intent/web-ui/web-ui-specs.md (30 specs, `WUI-*`)

### Tests
- web-ui/test/route.test.ts (`WUI-022`)
- firebot/leaderboard/test/service.test.ts (`WUI-006` to `WUI-010`, `WUI-018`, `WUI-024`, `WUI-025`, `WUI-028`, `WUI-029`, `WUI-030`)
- firebot/quiz/test/page.test.ts (`WUI-008` to `WUI-011`, `WUI-017`, `WUI-026`)

### Docs
- site/app.md, site/leaderboard/standings-page.md, site/quiz/manage-page.md
- mintlify/app.mdx, mintlify/leaderboard/standings-page.mdx, mintlify/quiz/manage-page.mdx

### Code
- web-ui/ (build in `web-ui/build.mjs`, interface in `web-ui/src/`: `app.tsx`, `route.ts`, `standings.tsx`, `quiz.tsx`)
- firebot/leaderboard/src/service.ts, firebot/leaderboard/src/assets.ts
- firebot/quiz/src/page.ts

## Work Required

| Area | Specs | Implemented | Gap | Deferred |
|---|---|---|---|---|
| Delivery | WUI-001 to WUI-005 | 5 | 0 | 0 |
| Serving | WUI-006 to WUI-011 | 6 | 0 | 0 |
| Behaviour | WUI-012 to WUI-020 | 3 | 6 | 0 |
| One application | WUI-021 to WUI-030 | 10 | 0 | 0 |

WUI-012 to WUI-017 are built and checked by hand in a browser, with no automated tests yet. WUI-019 and WUI-020 were checked in a browser against a stand-in server, and the routes they call are tested (LBR-019 to LBR-027).
