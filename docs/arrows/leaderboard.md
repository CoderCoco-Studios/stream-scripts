# Arrow: leaderboard

The Firebot script that awards points for the first viewers to redeem `First?`, for chatting during a stream, for being in chat while it is live, for watch and sub streaks, for LurkBaits fishing catches, and for subs, gifts, bits and raids, shows an all-time or monthly leaderboard, and draws a monthly giveaway.

## Status

**MAPPED** — not audited. Unit-tested; not yet run in a live Firebot with OBS.

## References

### HLD
- docs/high-level-design.md

### LLD
- docs/intent/leaderboard/leaderboard-design.md

### EARS
- docs/intent/leaderboard/leaderboard-specs.md (137 specs, `LB-*`)

### Tests
- firebot/leaderboard/test/leaderboard.test.ts
- firebot/leaderboard/test/stream.test.ts
- firebot/leaderboard/test/monthly.test.ts
- firebot/leaderboard/test/setup.test.ts
- firebot/leaderboard/test/lurk.test.ts
- firebot/leaderboard/test/knownbots.test.ts
- firebot/leaderboard/test/fishing.test.ts
- firebot/leaderboard/test/history.test.ts
- firebot/leaderboard/test/activity.test.ts
- firebot/leaderboard/test/service-calls.test.ts
- vitest.config.mjs (imports the sql.js `.wasm` file as bytes, as the build does)

### Code
- firebot/leaderboard/src/leaderboard.ts
- firebot/leaderboard/src/firebot.ts
- firebot/leaderboard/src/session.ts
- firebot/leaderboard/src/ranking.ts
- firebot/leaderboard/src/month.ts
- firebot/leaderboard/src/giveaway.ts
- firebot/leaderboard/src/store.ts
- firebot/leaderboard/src/support.ts
- firebot/leaderboard/src/lurk.ts
- firebot/leaderboard/src/knownbots.ts
- firebot/leaderboard/src/fishing.ts
- firebot/leaderboard/src/activity.ts
- firebot/leaderboard/src/names.ts
- firebot/leaderboard/src/wasm.d.ts
- firebot/leaderboard/leaderboard.firebotsetup

## Architecture

**Purpose:** Keep a history of point awards and show the top 5, all-time or this month, on screen and in chat, and draw monthly giveaway winners.

**Key Components:**
1. Script — records a redemption once or a real Twitch event, routes chat, fishing catches, stream started, stream ended, outgoing raid, End stream, giveaway and lurk runs, returns the OBS and chat effects, and logs a timing line
2. Ranking — totals points per Twitch user ID, in SQL for the leaderboard, and orders the top 5
3. Store — loads all records from `points.sqlite`, appends one, and reads or changes the database as one step, using sql.js embedded in the bundle and loaded once; checks every record only when the file holds something the script neither checked nor wrote; imports a `points.json` history when there is no database
4. Support — maps a Twitch event, support or watch streak, to its points and record data
5. Session — counts chat in a stream session, awards first chatters and the top chatter, expires a session never ended
6. Month — calendar months in local time, and the records that fall in one
7. Giveaway — decides who can win, draws the winners, saves and reads results in `points.sqlite`, and words the announcements
8. Firebot — asks whether the stream is live, who is in chat and who a display name belongs to, asks the streamer whether it is over and looks up user IDs for excluded usernames; keeps what must outlive a script reload on `globalThis`
9. Setup file — creates the events, commands, lurk timer and reward effect lists in one Firebot import
10. Lurk — pays everyone in chat each minute for the time since they were last seen, kept in the `lurk_seen` table
11. Known bots — asks Firebot's role check whether a viewer is a Known Bot, keeps each answer for a day, and lets chat, redemptions, fishing, lurk and the giveaway skip them
12. Fishing — reads a LurkBaits catch from a chat message and values it
13. Activity — notes who chatted or redeemed channel points each month, which a viewer must have done to win

**Depends on:** release (ships `leaderboard.js` and `leaderboard.firebotsetup`); leaderboard-service (owns the history while it runs, LB-124, LB-125).

## Spec Coverage

| Category | Spec IDs | Implemented | Deferred | Gaps |
|----------|----------|-------------|----------|------|
| Recording | LB-001 to LB-005 | 5 | 0 | 0 |
| Storage | LB-006, LB-007, LB-017, LB-018, LB-111 | 5 | 0 | 0 |
| Calls through the service | LB-124, LB-125 | 2 | 0 | 0 |
| Ranking | LB-008 to LB-010 | 3 | 0 | 0 |
| Display | LB-011 to LB-016 | 6 | 0 | 0 |
| Support points | LB-019 to LB-026 | 8 | 0 | 0 |
| Timing log | LB-027 | 1 | 0 | 0 |
| Stream sessions | LB-028 to LB-036 | 9 | 0 | 0 |
| Chat points | LB-037 to LB-040 | 4 | 0 | 0 |
| Ending a stream | LB-041 to LB-050, LB-122, LB-123 | 12 | 0 | 0 |
| Stream start and dialog failures | LB-051 to LB-054 | 4 | 0 | 0 |
| Monthly leaderboard | LB-055 to LB-058 | 4 | 0 | 0 |
| Giveaway | LB-059 to LB-077 | 19 | 0 | 0 |
| Firebot setup file | LB-078 to LB-090, LB-101, LB-118 to LB-121 | 18 | 0 | 0 |
| Streaks | LB-099, LB-100 | 2 | 0 | 0 |
| Lurk points | LB-091 to LB-098, LB-126 to LB-128, LB-130 to LB-136, LB-138 | 19 | 0 | 0 |
| Known bot waits | LB-137 | 1 | 0 | 0 |
| Fishing points | LB-102 to LB-110 | 9 | 0 | 0 |
| Giveaway activity | LB-112 to LB-117 | 6 | 0 | 0 |

**Summary:** 137 of 137 specs implemented.

## Key Findings

1. **Never run in a live Firebot** — effects, trigger fields, event data and the logger come from the Firebot source.
2. **Renaming the script starts an empty history** — the data folder is named after the manifest name.
3. **Corrections are made with a SQLite tool** — a refunded redemption keeps its points.
4. **Each write replaces the whole database file** — sql.js works on an in-memory copy, so an edit saved by another program during a run can be overwritten.
5. **A replayed event counts again** — Firebot passes no event ID.
6. **Gifts depend on a Firebot setting** — with individual gift events after a community gift not ignored, each sub counts twice.
7. **The dialog can be lost** — if Firebot's window never answers, no other dialog opens until Firebot restarts; End stream is the fallback.
8. **Dialog answers are shared** — Firebot sends an input dialog's answer to every caller waiting on one, including its own features. The dialog is also unseen while Firebot is minimized to the tray.
9. **The script runs on every chat message** — Firebot reloads the file each time; the cost has not been measured in a live Firebot.

10. **A draw with exclusions needs Twitch** — records hold display names, so nothing is drawn unless Twitch gives user IDs for the excluded usernames. A misspelled name among found ones excludes nobody.
11. **A draw does not wait for the stream to end** — an open session's top chatter award is not yet counted.
12. **The setup file has never been imported** — its shape comes from the Firebot source.
13. **Rewards are wired by hand** — setups cannot hold them, and a Run Effect List effect records nothing.
14. **Lurk points grow the history fastest** — one record per viewer every minute. Measured outside Firebot, the last of 30 chat messages arriving at once takes about 0.5 s at 54,000 records and 1.2 s at 120,000; the cost is saving the file once per message, and grows with it.
15. **The chatter list has no error signal** — Firebot returns an empty list when the request fails, so a failed award is silent apart from Firebot's own log.
16. **Fishing depends on LurkBaits' default wording** — taken from one sample message; a changed or customised message earns nothing, silently. A rarity of two words would be split into the fish name.
17. **Activity is only as complete as the events** — a chat or redemption while Firebot is closed is not seen, and Firebot passes on a custom reward redemption only for a reward it knows about.
18. **Known Bots rely on Firebot's internal restriction manager** — read from Firebot's source and never tried in a live Firebot. Scripts are not told it exists; if a Firebot update removes it, nobody is skipped as a bot; if it starts failing, lurk points wait for each viewer's check and the giveaway draw does not happen.

## Work Required

### Must Fix
1. Import the setup file in a live Firebot (LB-078 to LB-090, LB-101)
2. Run in a live Firebot with OBS (LB-001, LB-011, LB-013, LB-019, LB-027, LB-031, LB-041, LB-042, LB-047, LB-051, LB-053, LB-055, LB-059, LB-063, LB-070, LB-073, LB-091, LB-099, LB-100, LB-102, LB-106, LB-113, LB-114, LB-122)
