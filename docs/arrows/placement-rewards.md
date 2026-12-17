# Arrow: placement-rewards

The part of the leaderboard service that creates the first, second and third place channel point rewards and opens one place at a time while the stream is live.

## Status

**MAPPED** — sampled 2026-12-16. Unit-tested against a fake Twitch rewards API; not yet run in a live Firebot.

## References

### HLD
- docs/high-level-design.md

### LLD
- docs/intent/placement-rewards/placement-rewards-design.md

### EARS
- docs/intent/placement-rewards/placement-rewards-specs.md (20 specs, `LBR-*`)

### Tests
- firebot/leaderboard/test/rewards.test.ts (`LBR-*`)
- firebot/leaderboard/test/service.test.ts (LBR-020, the wiring)

### Docs
- site/leaderboard/placement-rewards.md
- mintlify/leaderboard/placement-rewards.mdx

### Code
- firebot/leaderboard/src/rewards.ts
- firebot/leaderboard/src/service.ts (starts it)

## Architecture

**Purpose:** Keep the three place rewards in order, so a place cannot be redeemed before the one before it.

**Key Components:**
1. Settings — `placement-rewards.json` in the service's data folder, read each time the service acts
2. Reconciler — lists the rewards, creates missing ones, and sets each place open, paused or disabled from Twitch's in-stock state
3. Event handler — acts on Stream Online, Stream Offline and redemption events from Firebot's event manager, one change at a time

**Depends on:** leaderboard-service (the startup script it runs inside).

## Spec Coverage

| Category | Spec IDs | Implemented | Deferred | Gaps |
|----------|----------|-------------|----------|------|
| Settings | LBR-001 to LBR-004 | 4 | 0 | 0 |
| Creating the rewards | LBR-005 to LBR-007 | 3 | 0 | 0 |
| Which place is open | LBR-008 to LBR-012 | 5 | 0 | 0 |
| When it acts | LBR-013 to LBR-017 | 5 | 0 | 0 |
| Failures | LBR-018 to LBR-020 | 3 | 0 | 0 |
