# Arrow: leaderboard-service

The Firebot startup script that owns the leaderboard's points history while Firebot runs, takes the leaderboard script's reads and writes, keeps and retries a save that fails, and serves a read-only page of the standings to a browser on the streaming machine.

## Status

**MAPPED** — sampled 2026-12-13. Unit-tested; not yet run in a live Firebot.

## References

### HLD
- docs/high-level-design.md

### LLD
- docs/intent/leaderboard-service/leaderboard-service-design.md

### EARS
- docs/intent/leaderboard-service/leaderboard-service-specs.md (41 specs, `LBS-*`)
- docs/intent/leaderboard/leaderboard-specs.md (LB-124, LB-125: the leaderboard script's side of the calls)

### Tests
- firebot/leaderboard/test/service.test.ts (`LBS-*`)
- firebot/leaderboard/test/service-calls.test.ts (LB-124, LB-125)

### Docs
- site/leaderboard/standings-page.md
- mintlify/leaderboard/standings-page.mdx

### Code
- firebot/leaderboard/src/service.ts (built to `leaderboard-service.js`)
- firebot/leaderboard/src/names.ts
- firebot/leaderboard/src/store.ts (`ServiceHandle`, `loadFileRecords`, the schemas)
- firebot/leaderboard/src/ranking.ts (`rankedViewers`)
- firebot/leaderboard/package.json (`build` makes both scripts)

## Architecture

**Purpose:** Be the one owner of `points.sqlite` while Firebot runs, and show the standings in a browser.

**Key Components:**
1. Handle — the object on `globalThis` with `contract`, `dataDir`, `read` and `update`
2. Store — loads the history when first asked, saves by temporary file and rename, retries a failed save every 5 seconds, and reloads a file changed by someone else
3. Page — two GET routes on Firebot's web server, loopback and `Host` checks, a top 5 view and a detailed view built as HTML with no script

**Depends on:** release (ships `leaderboard-service.js`). The leaderboard script calls it when it is running (LB-124, LB-125).

## Spec Coverage

| Category | Spec IDs | Implemented | Deferred | Gaps |
|----------|----------|-------------|----------|------|
| Script and handle | LBS-001 to LBS-004 | 4 | 0 | 0 |
| Calls | LBS-005 to LBS-009, LBS-041 | 6 | 0 | 0 |
| Loading | LBS-010 to LBS-013 | 4 | 0 | 0 |
| Saving | LBS-014 to LBS-016 | 3 | 0 | 0 |
| Changes to the file by someone else | LBS-017 to LBS-019 | 3 | 0 | 0 |
| Page routes and access | LBS-020 to LBS-025 | 6 | 0 | 0 |
| Page ranking | LBS-026, LBS-027 | 2 | 0 | 0 |
| Top 5 view | LBS-028 to LBS-031 | 4 | 0 | 0 |
| Detailed view | LBS-032 to LBS-037 | 6 | 0 | 0 |
| Page behaviour | LBS-038 to LBS-040 | 3 | 0 | 0 |

**Summary:** 41 of 41 specs implemented.

## Key Findings

1. **Never run in a live Firebot** — the startup script contract, `registerCustomRoute` and the run request come from the Firebot source.
2. **The page sees Express's request and response** — it reads `socket.remoteAddress`, `headers.host` and `query`, and answers with `status`, `set` and `send`.
3. **Both scripts bundle their own sql.js** — the leaderboard script works on a database object from the service's copy.

## Work Required

### Must Fix
1. Run in a live Firebot: the startup script, the web routes and the page in a browser (LBS-001, LBS-002, LBS-003, LBS-020, LBS-022, LBS-023)
