# Arrow: leaderboard

The Firebot script that awards points for first, second and third redemptions and for subs, gifts, bits and raids, and shows a leaderboard.

## Status

**MAPPED** — not audited. Unit-tested; not yet run in a live Firebot with OBS.

## References

### HLD
- docs/high-level-design.md

### LLD
- docs/intent/leaderboard/leaderboard-design.md

### EARS
- docs/intent/leaderboard/leaderboard-specs.md (27 specs, `LB-*`)

### Tests
- firebot/leaderboard/test/leaderboard.test.ts
- vitest.config.mjs (imports the sql.js `.wasm` file as bytes, as the build does)

### Code
- firebot/leaderboard/src/leaderboard.ts
- firebot/leaderboard/src/ranking.ts
- firebot/leaderboard/src/store.ts
- firebot/leaderboard/src/support.ts
- firebot/leaderboard/src/wasm.d.ts

## Architecture

**Purpose:** Keep a history of point awards and show the all-time top 5 on screen and in chat.

**Key Components:**
1. Script — records a redemption once or a real Twitch event, returns the OBS and chat effects, and logs one timing line per run
2. Ranking — totals points per Twitch user ID and orders the top 5
3. Store — loads all records from `points.sqlite` and appends one, using sql.js embedded in the bundle; imports a `points.json` history when there is no database
4. Support — maps a Twitch event to its points and record data

**Depends on:** release (ships `leaderboard.js` in the zip).

## Spec Coverage

| Category | Spec IDs | Implemented | Deferred | Gaps |
|----------|----------|-------------|----------|------|
| Recording | LB-001 to LB-005 | 5 | 0 | 0 |
| Storage | LB-006, LB-007, LB-017, LB-018 | 4 | 0 | 0 |
| Ranking | LB-008 to LB-010 | 3 | 0 | 0 |
| Display | LB-011 to LB-016 | 6 | 0 | 0 |
| Support points | LB-019 to LB-026 | 8 | 0 | 0 |
| Timing log | LB-027 | 1 | 0 | 0 |

**Summary:** 27 of 27 specs implemented.

## Key Findings

1. **Never run in a live Firebot** — effects, trigger fields, event data and the logger come from the Firebot source.
2. **Renaming the script starts an empty history** — the data folder is named after the manifest name.
3. **Corrections are made with a SQLite tool** — a refunded redemption keeps its points.
4. **Each write replaces the whole database file** — sql.js works on an in-memory copy, so an edit saved by another program during a run can be overwritten.
5. **A replayed event counts again** — Firebot passes no event ID.
6. **Gifts depend on a Firebot setting** — with individual gift events after a community gift not ignored, each sub counts twice.

## Work Required

### Must Fix
1. Run in a live Firebot with OBS (LB-001, LB-011, LB-013, LB-019, LB-027)
