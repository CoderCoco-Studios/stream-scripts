# Arrow: quiz

The Firebot startup script that posts trivia questions in chat on a timer or from channel point redemptions, checks chat for the first correct answer, and records the winner as leaderboard points through the leaderboard service. It also creates and pauses its own channel point rewards and serves a page for managing questions and settings.

## Status

**MAPPED** — sampled 2026-12-16. Unit-tested against stand-ins for Firebot and the trivia service; not yet run in a live Firebot.

## References

### HLD
- docs/high-level-design.md

### LLD
- docs/intent/quiz/quiz-design.md

### EARS
- docs/intent/quiz/quiz-specs.md (`QZ-*`)
- docs/intent/leaderboard/leaderboard-specs.md (LB-061: quiz points count as play)
- docs/intent/leaderboard-service/leaderboard-service-specs.md (LBS-034: the Quiz column)
- docs/intent/installer/installer-specs.md (INST-016: registers `quiz.js`)

### Tests
- firebot/quiz/test/ (`QZ-*`)
- firebot/leaderboard/test/monthly.test.ts (LB-061), firebot/leaderboard/test/service.test.ts (LBS-034)
- installer/install.test.mjs (INST-016)

### Docs
- site/quiz/, mintlify/quiz/

### Code
- firebot/quiz/src/ (built to `quiz.js`)
