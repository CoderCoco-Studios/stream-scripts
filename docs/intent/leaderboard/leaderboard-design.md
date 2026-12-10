---
parent: high-level-design
prefix: LB
---

# Leaderboard

## Context and Design Philosophy

Viewers earn points by redeeming channel point rewards for being first, second or third to a
stream, and by supporting the channel with subs, gifted subs, bits and raids. The streamer
wants a running leaderboard on screen and in chat, and a history detailed enough to show other
things later or to move into a database.

The history is the source of truth. Totals and rankings are calculated from it each time.

## The script

One Firebot custom script, `leaderboard.js`, with two parameters:

| Parameter | Meaning |
|---|---|
| Place | `1`, `2` or `3` records that placement. `0` only shows the leaderboard |
| Text source name | OBS text source to update. Empty leaves OBS alone |

It is used once on each of the three rewards with its Place, once on a `!leaderboard` command
with Place `0`, and once on each Firebot event that awards support points.

| Run | Records | Updates OBS | Posts in chat |
|---|---|---|---|
| Place 1 to 3 | Yes, for a real viewer redemption | Yes | No |
| Place 0 | No | Yes | Yes |
| From a Twitch event | Yes, for a real event | Yes | No |

Limiting each reward to one redemption per stream is a Twitch reward setting. The script records
whatever Firebot sends it.

## Point records

Each award is one record:

```json
{
  "id": "7f3c9a2e-1b4d-4e8a-9c61-2d5f8b0a4e17",
  "userId": "12345678",
  "user": "alice",
  "at": "2026-12-09T22:17:00.000Z",
  "points": 500,
  "data": { "type": "placement", "place": 1, "redemptionId": "..." }
}
```

- `userId` is the Twitch user ID and identifies the viewer. `user` is the display name at the
  time; the leaderboard shows the most recent one.
- `points` is fixed when awarded: 500, 300 and 100 for first, second and third.
- `data.type` names the kind of event; the rest of `data` belongs to that type. A new way of
  earning points adds a type and needs no change to totals or ranking.

## Which runs count

A placement is recorded when the trigger is a channel reward redemption carrying a Twitch user ID.
Test runs and manual triggers in Firebot carry the streamer's name, so they record nothing and
only refresh the display. Re-running a redemption from Firebot's activity feed repeats its
redemption ID, which is recorded once.

## Support points

The script reads which Twitch event ran it and ignores the Place parameter.

| Firebot event | Points | Awarded to | `data` |
|---|---|---|---|
| Sub (new or resub) | 500 | Subscriber | `sub`: plan, whether a resub |
| Gift sub | 250 | Gifter | `gift`: count of 1 |
| Community subs gifted | 250 per sub | Gifter | `gift`: count |
| Cheer, and the three bits power-ups | 50 per full 100 bits | Cheerer | `bits`: amount |
| Raid | 20 per viewer, at most 2000 | Raider | `raid`: viewer count |

An anonymous gift, an award worth no points, and any other event record nothing.

Simulated and manually fired events record nothing. Replaying an event from Firebot's activity
feed looks identical to a new one and counts again, because Firebot passes no event ID.

Firebot reports a resub only when the viewer shares it in chat. It reports a community gift once
as a whole, provided its setting to ignore the individual gift events that follow stays on (the
default); with it off, each sub is counted twice.

## Storage

Records live in a SQLite database, `points.sqlite`, in the script's Firebot data folder
(`runRequest.scriptDataDir`, under the profile's `script-data`). The folder and database are
created when the first record is written.

```sql
CREATE TABLE points (
  id      TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  user    TEXT NOT NULL,
  at      TEXT NOT NULL,   -- ISO 8601, UTC
  points  INTEGER NOT NULL,
  type    TEXT NOT NULL,   -- data.type
  data    TEXT NOT NULL    -- the whole data object, as JSON
);
PRAGMA user_version = 1;
```

The script uses sql.js, SQLite compiled to WebAssembly, embedded in `leaderboard.js` so the
installed script stays one file. sql.js works on a copy of the database in memory: the script
reads the file, changes the copy, writes it to a temporary name and renames that over the
original. Loading sql.js is asynchronous, so `run` is too; everything from reading the file to
renaming happens without yielding, so two events cannot interleave.

Reading and writing sit in one module with two operations, load all records and append one.

If the file exists but is not a version 1 points database, the script reports an error and leaves
it untouched.

The folder name comes from the script's manifest name, so renaming the script would start a new,
empty history.

### Importing a JSON history

When there is no database but the folder holds `points.json` (`{ "version": 1, "records": [...] }`),
the script copies every record into a new database and renames the file to
`points.json.imported`. A `points.json` that cannot be read in full is reported as an error and
left in place.

## Ranking and display

A viewer's score is the sum of their points. Equal scores rank by number of firsts, then seconds,
then thirds, then name. The top 5 are shown. The leaderboard is all-time: every record counts and
nothing resets.

Refunding a redemption in Twitch leaves its record, so the viewer keeps the points.

OBS gets one line per viewer:

```
🏆 Leaderboard
1. alice - 1400 pts
2. bob - 1100 pts
```

Chat gets a single line: `🏆 1. alice (1400) | 2. bob (1100)`. With no records, both say
`No points yet`.

## Effects

The script returns Firebot effects: `firebot:obs-set-source-text` with `textSource: "static"`,
and for Place 0 `firebot:chat` sent by the bot account. Field names are taken from the Firebot
5.67.0 source.

## Timing log

Each run writes one line to Firebot's log giving what ran it, whether it succeeded, how long it
took in total and in the database, and how many records there are, so a slowdown can be seen and
placed. The line carries no viewer names or IDs.

## Build and delivery

The source lives in `firebot/leaderboard/`, built and tested like the countdown scripts. One
release carries every script under `firebot/`.

## Decisions & Alternatives

| Decision | Chosen | Alternatives Considered | Rationale |
|----------|--------|------------------------|-----------|
| What is stored | One record per award | Running totals per viewer | History supports later views such as streaks or monthly leaders |
| Storage | SQLite file through sql.js | A JSON file; better-sqlite3; a hosted database | Queryable with ordinary SQLite tools. better-sqlite3 is native code that must match Firebot's runtime, and a hosted database needs an account and a connection mid-stream |
| Scoring | Points saved on the record | Calculated from the place when displayed | Other event types carry their own value, and past awards keep theirs |
| Viewer identity | Twitch user ID | Username | Viewers can change their name |
| How the place is known | Script parameter | Reading the reward name | Rewards can be named and renamed freely |
| Bits rounding | Full hundreds only | Proportional points | Matches the advertised rate and keeps scores round |
| Replayed events | Count again | Guessing duplicates from matching amounts and times | A guess would also drop two real identical cheers |
| One script or two | One, with Place 0 for showing | A separate show script | Shares storage and ranking with no duplicated setup |

## Open Questions & Future Decisions

### Deferred
1. Other point events, and views over the history.
2. Correcting or removing a record means editing the database with a SQLite tool.
