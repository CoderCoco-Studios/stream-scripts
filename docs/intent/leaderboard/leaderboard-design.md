---
parent: high-level-design
prefix: LB
---

# Leaderboard

## Context and Design Philosophy

Viewers earn points by redeeming channel point rewards for being first, second or third to a
stream, by being among the first to chat or chatting the most during a stream, and by supporting
the channel with subs, gifted subs, bits and raids. The streamer wants a running leaderboard on
screen and in chat, and a history detailed enough to show other things later or to move into a
database.

Streams drop and Firebot restarts. Nothing a viewer has done during a stream may be lost to
either, and only the streamer decides that a stream is over.

The history is the source of truth. Totals and rankings are calculated from it each time.

## The script

One Firebot custom script, `leaderboard.js`, with four parameters:

| Parameter | Meaning |
|---|---|
| Place | `1`, `2` or `3` records that placement. `0` only shows the leaderboard |
| Text source name | OBS text source to update. Empty leaves OBS alone |
| Excluded usernames | Comma-separated accounts that earn no chat points. Used on the chat message event |
| End stream | On a hotkey or command, ends the stream session and awards the top chatter |

It is used once on each of the three rewards with its Place, once on a `!leaderboard` command
with Place `0`, once on each Firebot event that awards support points, on the Chat Message,
Stream Started and Stream Ended events, and on a hotkey or command with End stream on.

| Run | Records | Updates OBS | Posts in chat |
|---|---|---|---|
| Place 1 to 3 | Yes, for a real viewer redemption | Yes | No |
| Place 0 | No | Yes | Yes |
| From a support event | Yes, for a real event | Yes | No |
| From the chat message event | Chat activity | Only when points are awarded | No |
| From the stream started event | That the stream went live | No | No |
| From the stream ended event | Only once the streamer confirms | On confirmation | The top chatter, on confirmation |
| End stream | The top chatter award | Yes | The top chatter |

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
- `points` is fixed when awarded; a placement is worth 500, 300 and 100 for first, second and
  third.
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

## Chat points

| Earned by | Points | `data` |
|---|---|---|
| First, second and third viewer to chat in a stream session | 500, 300, 100 | `first-chat`: place, session ID |
| Most counted messages in a stream session, awarded when it ends | 1000 | `top-chatter`: counted messages, session ID |

These are separate from the placement redemptions, and a viewer can earn both.

At most one message per viewer per minute counts: a message counts when it arrives at least 60
seconds after that viewer's last counted one. Between viewers with equal counts, the one who
reached the count first wins. One viewer wins, however few messages were counted.

The streamer account, the bot account (both from `runRequest.firebot.accounts`) and the Excluded
usernames earn nothing from chat. Excluded names are matched against username and display name,
ignoring case, surrounding spaces and a leading `@`. Exclusion applies as messages arrive, so a
name added mid-stream keeps what it has already counted. Simulated and manual chat events record
nothing.

## Stream sessions

A stream session is the script's own notion of one stream. It is stored in the database as it
happens and stays open through stream drops, OBS restarts and Firebot restarts, until the
streamer confirms the stream is over.

```mermaid
stateDiagram-v2
    [*] --> open: counted message while live
    open --> open: counted message while live
    open --> ended: streamer confirms (top chatter awarded)
    open --> expired: next stream starts over 8 hours later (no award)
```

A session opens on the first counted message while Twitch reports the stream live
(`runRequest.modules.twitchApi.streams.getStreamersCurrentStream()`). Chat while offline, or while
the status cannot be read, is not counted at all. The status is asked for only when a message
would otherwise count, and a "live" answer is reused for 60 seconds. An "offline" answer is not
reused, so the first messages of a stream are not missed. A status Twitch has not given within 5
seconds counts as unreadable and a later answer is ignored, because Firebot drops the effects of a
script that runs longer than 10 seconds.

Messages are counted in the order they arrive: one waits for those before it, even when its own
status is known first. A message is timed from its arrival, however long it waits, so the
once-a-minute rule and the stored times do not depend on how fast Twitch answers.

Ending a stream takes its turn in the same order: every message that arrived before the end is
counted first, and those arriving after it wait until the session is closed. The wait is at most
the 5 seconds a status check is given, which leaves the End stream run inside Firebot's 10
seconds.

Twitch can go on reporting "offline" for a while after a stream starts, which is when the
first-chatter awards are earned. The Twitch Stream Started event therefore records the time the
stream went live, and for a message arriving in the 5 minutes after it an "offline" or unreadable
status counts as live, with that time as the stream's start. A message that arrived before the
event gets no such allowance. The Stream Ended event discards the time. Without a Stream Started
event, only Twitch's answer counts.

Two rules keep one stream's session apart from the next:

- **Never confirmed.** When the stream now live started more than 8 hours after the open
  session's last counted message, that session expires: it closes with no top chatter award, and
  a new one opens. A stream that stays live never expires its own session, however quiet.
- **Already ended.** When a session the streamer ended counted a message after the stream now
  live started, that broadcast is over as far as points go: chat during it opens no new session,
  so the first-chatter awards are not handed out twice. Ending an earlier stream's session late,
  after the next stream has started, leaves the new stream free to open its own.

## Ending a stream

### Asking

When the Twitch Stream Ended event runs the script and a session is open, the script opens
Firebot's text input dialog (`frontendCommunicator.fireEventAsync("openGetInputModal", ...)`),
which has `yes` already filled in. Saving `yes` ends the session and awards the points to whoever
leads at that moment. The dialog says so and names the leader at the time it opens, who can be
overtaken by chat counted while it waits. Cancelling, closing, or saving anything else leaves the session
open, so a dropped stream carries on where it was.

Firebot drops the effects of a script that runs longer than 10 seconds, so the run returns as
soon as the dialog is requested, and the answer is handled when it arrives: the script writes the
database and hands the OBS and chat effects to `runRequest.modules.effectRunner.processEffects`.
The answer applies to the session the dialog asked about; if that session has since closed, it
does nothing. An answer other than `yes` is noted in Firebot's log. If `yes` cannot be saved,
there is no run left to report the failure, so the script raises a Firebot error popup
(`frontendCommunicator.send("error", ...)`) saying the stream was not ended and to use End stream.

Only one dialog waits at a time, because Firebot delivers every answer to every waiting dialog.
Firebot reloads the script on each run, so the waiting flag lives on `globalThis`. For the same
reason, an input dialog opened by Firebot or another script while this one waits can take its
answer, or give it theirs; anything but `yes` leaves the session open.

The dialog is part of Firebot's window, so it is not seen while Firebot is minimized to the tray.

If Firebot never answers (its window is gone or reloaded), the flag stays set until Firebot
restarts and the session stays open. The End stream fallback covers this.

### Without asking

A run with End stream on ends the open session at once. It is accepted from a hotkey, or from a
command sent by the streamer account. Other triggers, including Firebot's manual test of a
command, change nothing.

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

Stream sessions are in two more tables, added to the database the first time chat is recorded:

```sql
CREATE TABLE IF NOT EXISTS stream_sessions (
  id               TEXT PRIMARY KEY,
  started_at       TEXT NOT NULL,
  last_activity_at TEXT NOT NULL,   -- last counted message
  ended_at         TEXT,            -- NULL while open
  outcome          TEXT             -- NULL while open, then 'ended' or 'expired'
);
CREATE TABLE IF NOT EXISTS stream_chatters (
  session_id      TEXT NOT NULL,
  user_id         TEXT NOT NULL,
  user            TEXT NOT NULL,
  position        INTEGER NOT NULL, -- order of first message, from 1
  messages        INTEGER NOT NULL, -- counted messages
  last_counted_at TEXT NOT NULL,
  PRIMARY KEY (session_id, user_id)
);
CREATE TABLE IF NOT EXISTS stream_online (
  live_since TEXT NOT NULL          -- at most one row: the last Stream Started event
);
```

`user_version` stays 1: the `points` table is unchanged, and a version of the script without
these tables reads the database and keeps them.

The script uses sql.js, SQLite compiled to WebAssembly, embedded in `leaderboard.js` so the
installed script stays one file. sql.js works on a copy of the database in memory: the script
reads the file, changes the copy, writes it to a temporary name and renames that over the
original. Loading sql.js is asynchronous, so `run` is too; everything from reading the file to
renaming happens without yielding, so two events cannot interleave.

The script runs on every chat message, so two things are kept on `globalThis` between runs: the
loaded sql.js, and the bytes of the last database that passed the record check. A run that finds
the file unchanged does not check every record again; any difference is checked in full.

Reading and writing sit in one module: load all records, append one, and read or change the
database as one step. A change that does nothing writes nothing, so the many chat messages that
do not count leave the file alone.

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

A viewer's score is the sum of their points. Equal scores rank by number of first-place
redemptions, then second, then third, then name. The top 5 are shown. The leaderboard is all-time: every record counts and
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

The top chatter award is announced in chat: `🏆 alice chatted the most this stream and earns 1000
points!`

## Effects

The script returns Firebot effects: `firebot:obs-set-source-text` with `textSource: "static"`,
and `firebot:chat` sent by the bot account. Field names are taken from the Firebot
5.67.0 source.

## Timing log

Each run writes one line to Firebot's log giving what ran it, whether it succeeded, how long it
took in total and in the database, and how many records there are, so a slowdown can be seen and
placed. A chat message that changes nothing writes no line, so chat does not flood the log. The
line carries no viewer names or IDs.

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
| When a stream ends | The streamer confirms | The offline event or a timeout ends it | A dropped stream looks exactly like a finished one |
| A session never confirmed | Expires with no award | Award it automatically; ask before opening the next | Nothing is awarded without the streamer's say, and the next stream's first chatters cannot wait for an answer |
| Expiry gap | 8 hours from last counted message to the next stream's start | A calendar day; a shorter gap | Outlasts any technical difficulty, and is shorter than the gap between daily streams |
| Chat while offline | Not counted | Counted into an open session | Chat between streams would keep an old session looking current |
| Slow "live" status at stream start | Trust the Stream Started event for 5 minutes | Count all chat for a while; wait for Twitch | The event is Twitch's own signal, and the window closes before a stale one can matter |
| Which broadcast was ended | The ended session's last counted message against the stream's start | The time the streamer ended it | A late End stream for the previous stream must not silence the current one |
| Failed save after the dialog | Firebot error popup | A bot message in chat | Only the streamer needs to know |
| Minute rule | 60 seconds since the viewer's last counted message | Clock minutes | Two messages a second apart never both count |
| Top chatter tie | Whoever reached the count first | All tied viewers get the award | One award per stream, decided without chance |
| Confirmation | Input dialog with `yes` filled in | A chat command only; a Firebot notification | One click, and Firebot has no confirm dialog a script can open |
| Fallback command | Streamer account only | Leave restriction to Firebot's command settings | A viewer cannot end the stream even if the command is left unrestricted |
| Session storage | Extra tables, `user_version` 1 | A separate file; version 2 | One file to back up, and older script versions still read it |

## Open Questions & Future Decisions

### Deferred
1. Other point events, and views over the history.
2. Correcting or removing a record means editing the database with a SQLite tool. This includes
   awarding the top chatter of an expired session.
3. Messages from a shared chat session count like any other.
4. The dialog is not reopened after a Firebot restart; the next Stream Ended event or the End
   stream fallback closes the session.
