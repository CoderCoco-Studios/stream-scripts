# Arrow: countdown

The Firebot scripts that count down to stream start in an OBS text source.

## Status

**MAPPED** — last audited 2026-12-07 (git SHA `b93dc7d`). Unit-tested; not yet run in a live Firebot with OBS.

## References

### HLD
- docs/high-level-design.md

### LLD
- docs/intent/countdown/countdown-design.md

### EARS
- docs/intent/countdown/countdown-specs.md (7 specs, `CD-*`)

### Tests
- firebot/countdown/test/countdown.test.ts

### Code
- firebot/countdown/src/countdown-start.ts
- firebot/countdown/src/countdown-tick.ts
- firebot/countdown/src/types.ts

## Architecture

**Purpose:** Show the time left before the stream starts, updated every second.

**Key Components:**
1. Start script — fixes the end time and returns a counted loop of tick and one-second delay
2. Tick script — formats the time left and returns one Set OBS Source Text effect

## Spec Coverage

| Category | Spec IDs | Implemented | Deferred | Gaps |
|----------|----------|-------------|----------|------|
| Display | CD-001 to CD-004 | 4 | 0 | 0 |
| Control | CD-005 to CD-007 | 3 | 0 | 0 |

**Summary:** 7 of 7 specs implemented.

## Key Findings

1. **Loop length is fixed in advance** — each pass takes the delay plus execution time, so zero can be reached before the last pass.
2. **Tick filename is hard-coded** in the start script.
3. **Replacing a countdown is verified from Firebot's source only** — not yet seen in a live Firebot.

## Work Required

### Must Fix
1. Run in a live Firebot with OBS (CD-003, CD-005, CD-007)
