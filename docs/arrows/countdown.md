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
- docs/intent/countdown/countdown-specs.md (6 specs, `CD-*`)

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
| Control | CD-005 to CD-006 | 2 | 0 | 0 |

**Summary:** 6 of 6 specs implemented.

## Key Findings

1. **Nothing stops a running countdown** — `countdown-start.ts:35-70` starts a loop without regard to one already running; two loops would write to the same source (inferred, not reproduced).
2. **Loop length is fixed in advance** — `countdown-start.ts:42-44`; each pass takes the delay plus execution time, so zero can be reached before the last pass.
3. **Tick filename is hard-coded** — `countdown-start.ts:8`.
4. **Manual setup advice invites committing a user path** — `firebot/countdown/README.md:16-18` suggests editing the build output folder in `package.json`.

## Work Required

### Must Fix
1. Run in a live Firebot with OBS (CD-003, CD-005)

### Should Fix
1. Decide how a running countdown is stopped or replaced
2. Remove the build-into-Firebot advice from the README
