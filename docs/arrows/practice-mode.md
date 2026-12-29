# Arrow: practice mode

A pretend stream for the leaderboard and the quiz: pretend Firebot, viewers and clock, run through the real script code, with points kept apart from the real standings.

## Status

**DRAFT** — design and specs written 2026-12-29, awaiting approval. No tests or code yet.

## References

### HLD
- docs/high-level-design.md

### LLD
- docs/intent/practice-mode/practice-mode-design.md

### EARS
- docs/intent/practice-mode/practice-mode-specs.md (42 specs, `PRC-*`)

### Tests
- none yet

### Docs
- none yet

### Code
- none yet

## Architecture

**Purpose:** Let the streamer try the leaderboard, `First?` and the quiz with no stream running, and let tests run a whole pretend stream.

**Key Components:**
1. Stage — pretend clock, viewers, Firebot and a practice folder, in the leaderboard service
2. Practice routes — state, standings, actions and wipe, local only
3. Quiz half — a second quiz engine wired to the stage through `globalThis`
4. Practice screen — a screen of the web interface

**Depends on:** leaderboard-service, placement-rewards, quiz.

## Spec Coverage

| Category | Spec IDs | Implemented | Deferred | Gaps |
|----------|----------|-------------|----------|------|
| The stage | PRC-001 to PRC-005 | 0 | 0 | 5 |
| Keeping practice apart | PRC-006 to PRC-009 | 0 | 0 | 4 |
| The pretend Firebot | PRC-010 to PRC-014 | 0 | 0 | 5 |
| Actions | PRC-015 to PRC-026 | 0 | 0 | 12 |
| The quiz in practice | PRC-027 to PRC-030 | 0 | 0 | 4 |
| Practice routes | PRC-031 to PRC-035 | 0 | 0 | 5 |
| The page | PRC-036 to PRC-039 | 0 | 0 | 4 |
| Scenarios in tests | PRC-040 to PRC-042 | 0 | 0 | 3 |
