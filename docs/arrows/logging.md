# Arrow: logging

Each script's own daily log files, shared by the countdown, leaderboard, service, quiz and placement rewards.

## Status

**MAPPED** — implemented 2026-12-29. Unit-tested; not yet run in a live Firebot.

## References

### HLD
- docs/high-level-design.md

### LLD
- docs/intent/logging/logging-design.md

### EARS
- docs/intent/logging/logging-specs.md (13 specs, `LOG-*`)

### Tests
- firebot/shared/log.test.ts
- firebot/leaderboard/test/logging.test.ts
- firebot/countdown/test/logging.test.ts
- firebot/quiz/test/script.test.ts (LOG-008)

### Code
- firebot/shared/log.ts
- firebot/leaderboard/src (store.ts, leaderboard.ts, firebot.ts, rewards.ts, service.ts)
- firebot/quiz/src, firebot/countdown/src

## Work Required

### Must Fix
1. Run in a live Firebot and read a real log file
