# Arrow: practice mode

A pretend stream for the leaderboard and the quiz: pretend Firebot, viewers and clock, run through the real script code, with points kept apart from the real standings. Also the Show and Hide buttons that put the real `First?` reward on Twitch while offline.

## Status

**PARTIAL** — sampled 2026-12-29. The stage, the routes, the quiz half and the reward preview are built and unit-tested. The Practice screen and the Show and Hide buttons are built but have no automated tests beyond their helpers (PRC-036 to PRC-039, PRC-054). Not yet run in a live Firebot.

## References

### HLD
- docs/high-level-design.md

### LLD
- docs/intent/practice-mode/practice-mode-design.md

### EARS
- docs/intent/practice-mode/practice-mode-specs.md (55 specs, `PRC-*`)

### Tests
- firebot/leaderboard/test/practice.test.ts (the stage, scenarios, `PRC-001` to `PRC-047`, `PRC-055`)
- firebot/leaderboard/test/practice-routes.test.ts (`PRC-031` to `PRC-035`, `PRC-048` to `PRC-052`)
- firebot/leaderboard/test/rewards.test.ts (`PRC-049`, `PRC-050`, `PRC-053`)
- firebot/quiz/test/practice.test.ts (`PRC-023`, `PRC-028`, `PRC-030`, `PRC-042`, `PRC-046`)
- web-ui/test/practice-lib.test.ts (`PRC-037` helpers) and web-ui/test/route.test.ts

### Docs
- site/leaderboard/practice-mode.md
- mintlify/leaderboard/practice-mode.mdx
- the Show and Hide section of site/leaderboard/placement-rewards.md and mintlify/leaderboard/placement-rewards.mdx

### Code
- firebot/leaderboard/src/practice.ts (the stage), src/clock.ts (pretend time and memory), src/standings.ts (standings shared with the page)
- firebot/leaderboard/src/service.ts (`registerPracticeRoutes`) and src/rewards.ts (`preview`)
- firebot/quiz/src/practice.ts (the practice quiz) and src/engine.ts (timers seam)
- web-ui/src/practice.tsx, web-ui/src/practice-lib.ts, web-ui/src/standings.tsx (Show and Hide buttons)

## Architecture

**Purpose:** Let the streamer try the leaderboard, `First?` and the quiz with no stream running, and let tests run a whole pretend stream.

**Key Components:**
1. Stage — pretend clock, viewers, Firebot and a practice folder, in the leaderboard service
2. Scope — `clock.ts` makes the script read the stage's time and memory during a stage's calls
3. Practice routes — state, standings, actions and wipe, local only
4. Quiz half — a second quiz engine on the stage's timers, reached through a factory on `globalThis`
5. Practice screen — a section of the web interface
6. Reward preview — `placement-preview` route and `PlacementRewards.preview`

**Depends on:** leaderboard-service, placement-rewards, quiz, web-ui.

## Spec Coverage

| Category | Spec IDs | Implemented | Deferred | Gaps |
|----------|----------|-------------|----------|------|
| The stage | PRC-001 to PRC-005 | 5 | 0 | 0 |
| Keeping practice apart | PRC-006 to PRC-009 | 4 | 0 | 0 |
| The pretend Firebot | PRC-010 to PRC-014 | 5 | 0 | 0 |
| Actions | PRC-015 to PRC-026 | 12 | 0 | 0 |
| The quiz in practice | PRC-027 to PRC-030 | 4 | 0 | 0 |
| Practice routes | PRC-031 to PRC-035 | 5 | 0 | 0 |
| The page | PRC-036 to PRC-039 | 4 | 0 | 0 |
| Scenarios in tests | PRC-040 to PRC-042 | 3 | 0 | 0 |
| Pretend time and memory | PRC-043 to PRC-047 | 5 | 0 | 0 |
| Showing the reward offline | PRC-048 to PRC-054 | 7 | 0 | 0 |
| No trace outside practice | PRC-055 | 1 | 0 | 0 |
