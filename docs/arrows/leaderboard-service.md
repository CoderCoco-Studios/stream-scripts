# Arrow: leaderboard-service

The Firebot startup script that owns the leaderboard's points history while Firebot runs, takes the leaderboard script's reads and writes, keeps and retries a save that fails, and serves a read-only page of the standings to a browser on the streaming machine.

## Status

**MAPPED** — sampled 2026-12-13. Specs reviewed; failing tests written; no code.

## References

### HLD
- docs/high-level-design.md

### LLD
- docs/intent/leaderboard-service/leaderboard-service-design.md

### EARS
- docs/intent/leaderboard-service/leaderboard-service-specs.md (40 specs, `LBS-*`)
- docs/intent/leaderboard/leaderboard-specs.md (LB-124, LB-125: the leaderboard script's side of the calls)

### Tests
- firebot/leaderboard/test/service.test.ts (`LBS-*`)
- firebot/leaderboard/test/service-calls.test.ts (LB-124, LB-125)

### Code
- firebot/leaderboard/src/service.ts (a stub that throws; built to `leaderboard-service.js` once written)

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
| Script and handle | LBS-001 to LBS-004 | 0 | 0 | 4 |
| Calls | LBS-005 to LBS-009 | 0 | 0 | 5 |
| Loading | LBS-010 to LBS-013 | 0 | 0 | 4 |
| Saving | LBS-014 to LBS-016 | 0 | 0 | 3 |
| Changes to the file by someone else | LBS-017 to LBS-019 | 0 | 0 | 3 |
| Page routes and access | LBS-020 to LBS-025 | 0 | 0 | 6 |
| Page ranking | LBS-026, LBS-027 | 0 | 0 | 2 |
| Top 5 view | LBS-028 to LBS-031 | 0 | 0 | 4 |
| Detailed view | LBS-032 to LBS-037 | 0 | 0 | 6 |
| Page behaviour | LBS-038 to LBS-040 | 0 | 0 | 3 |

**Summary:** 0 of 40 specs implemented.

## Work Required

### Must Fix
1. Write the code for LBS-001 to LBS-040 and LB-124, LB-125
2. Run in a live Firebot: the startup script, the web routes and the page in a browser
