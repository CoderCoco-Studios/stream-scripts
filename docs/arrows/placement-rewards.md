# Arrow: placement-rewards

The part of the leaderboard service that creates the one `First?` channel point reward and shows it while the stream is live, and the script's counting of each viewer's place.

## Status

**MAPPED** — sampled 2026-12-29. Unit-tested against a fake Twitch rewards API; not yet run in a live Firebot.

## References

### HLD
- docs/high-level-design.md

### LLD
- docs/intent/placement-rewards/placement-rewards-design.md

### EARS
- docs/intent/placement-rewards/placement-rewards-specs.md (27 specs, `LBR-*`)

### Tests
- firebot/leaderboard/test/rewards.test.ts (`LBR-*`)
- firebot/leaderboard/test/service.test.ts (LBR-020, the wiring)

### Docs
- site/leaderboard/placement-rewards.md
- mintlify/leaderboard/placement-rewards.mdx

### Code
- firebot/leaderboard/src/rewards.ts
- firebot/leaderboard/src/service.ts (starts it; the `placement` routes, LBR-019 to LBR-024)
- web-ui/src/standings.tsx (the Settings screen, WUI-019 and WUI-020)
- firebot/leaderboard/src/session.ts (`placeViewer`, LBR-016 and LBR-018) and src/leaderboard.ts (LBR-017)

## Architecture

**Purpose:** Offer one reward to the first viewers of each stream, and tell each viewer their place only after they redeem.

**Key Components:**
1. Settings — `placement-rewards.json` in the service's data folder, read each time the service acts
2. Reconciler — finds or creates the reward, sets its limits and enables it while live, disables it otherwise
3. Event handler — acts on Stream Online and Stream Offline events from Firebot's event manager, one change at a time
4. Placement — the leaderboard script counts the viewer's place since the stream went live and posts it
5. Settings page — the `placement` routes and the standings page's Settings screen, which save `placement-rewards.json` and make the service look at the reward again

**Depends on:** leaderboard-service (the startup script it runs inside).

## Spec Coverage

| Category | Spec IDs | Implemented | Deferred | Gaps |
|----------|----------|-------------|----------|------|
| Settings | LBR-001 to LBR-004 | 4 | 0 | 0 |
| The reward | LBR-005 to LBR-008 | 4 | 0 | 0 |
| When it acts | LBR-009 to LBR-012 | 4 | 0 | 0 |
| Failures | LBR-013 to LBR-015 | 3 | 0 | 0 |
| The place a viewer gets | LBR-016 to LBR-018 | 3 | 0 | 0 |
| Changing the settings on the page | LBR-019 to LBR-027 | 9 | 0 | 0 |
