---
parent: high-level-design
prefix: LB
---

# Leaderboard

## Context and Design Philosophy

Viewers earn points by redeeming the `First?` channel point reward among the first of a
stream, by being among the first to chat or chatting the most during a stream, by staying in chat
while the stream is live, by coming back stream after stream, by catching fish in the LurkBaits
chat game, by answering [quiz](../quiz/quiz-design.md) questions, and by supporting the channel with subs, gifted subs, bits and raids. The streamer wants a running leaderboard on
screen and in chat, all-time or for the current month, and a history detailed enough to show other
things later or to move into a database.

At the end of a month the streamer gives prizes: to the three highest scores, and to one more
viewer drawn at random so that everyone who took part has a chance. Prizes reward taking part, so
by default paid support does not count towards them.

Streams drop and Firebot restarts. Nothing a viewer has done during a stream may be lost to
either, and only the streamer decides that a stream is over.

The history is the source of truth. Totals and rankings are calculated from it each time.

## The script

One Firebot custom script, `leaderboard.js`, with nine parameters:

| Parameter | Meaning |
|---|---|
| Place | `1`, `2` or `3` records a redemption of the `First?` reward; the script works out the place. `0` only shows the leaderboard |
| Text source name | OBS text source to update. Empty leaves OBS alone |
| Excluded usernames | Comma-separated accounts that earn no chat or lurk points and cannot win a giveaway |
| End stream | On a hotkey or command, ends the stream session and awards the top chatter |
| Leaderboard period | `all-time` (default) or `month`: which leaderboard OBS and chat show |
| Giveaway | `off` (default), `current` or `previous`: on a hotkey or command, draws that month's winners |
| Support points count for giveaway | Off by default. On, subs, sub streaks, gifts, bits and raids count towards prizes |
| Lurk points | On a timer, pays everyone in chat for the minutes they were present while the stream is live |
| Fishing bot account | The account whose catch announcements earn points. Empty, the default, leaves fishing points off |

It is used once on the `First?` reward with Place 1, once on a `!leaderboard` command
with Place `0`, once on each Firebot event that awards points, on the Chat Message, Stream
Started, Stream Ended and Outgoing Raid Complete events, on a 60-second timer with Lurk points on, on a hotkey or command
with End stream on, and on a hotkey or command with Giveaway set. It also runs on the channel
point redemption events, to know who is [eligible for a giveaway](#who-can-win).

| Run | Records | Updates OBS | Posts in chat |
|---|---|---|---|
| Place 1 to 3 | Yes, for a real viewer redemption that is not a repeat | Yes | The viewer's place, when recorded |
| Place 0 | No | Yes | Yes |
| From a support or watch streak event | Yes, for a real event | Yes | No |
| Lurk points, from a timer | One award per viewer in chat, for the time since they were last seen | Only when points are awarded | No |
| From the chat message event | Chat activity, or a fishing catch | Only when points are awarded | No |
| From a channel point redemption event | That the viewer was active that month | No | No |
| From the stream started event | That the stream went live | No | No |
| From the stream ended event | Only once the streamer confirms | On confirmation | The top chatter, on confirmation |
| From the outgoing raid complete event | The top chatter award | Yes | The top chatter |
| End stream | The top chatter award | Yes | The top chatter |
| Giveaway | The drawn result | No | The winners |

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
- `points` is fixed when awarded; a placement is worth 500, 300 and 100 for the first, second and
  third viewer in a stream, and 50 for each later one.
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
| Sub, a resub with a shared streak | A further 100 per month of the streak, at most 1000 | Subscriber | `sub-streak`: months |
| Gift sub | 250 | Gifter | `gift`: count of 1 |
| Community subs gifted | 250 per sub | Gifter | `gift`: count |
| Cheer, and the three bits power-ups | 50 per full 100 bits | Cheerer | `bits`: amount |
| Raid | 20 per viewer, at most 2000 | Raider | `raid`: viewer count |

A resub with a shared streak makes two records, saved together: the sub and the streak bonus.
Firebot's `streak` on the Sub event is the number of consecutive months when the viewer shares it,
and empty when they do not. It reports `1` for a first sub, which is not a streak, so the bonus
needs `isResub` as well.

An anonymous gift, an award worth no points, and any event not listed here or under
[Watch streaks](#watch-streaks) record nothing.

Simulated and manually fired events record nothing. Replaying an event from Firebot's activity
feed looks identical to a new one and counts again, because Firebot passes no event ID.

Firebot reports a resub only when the viewer shares it in chat. It reports a community gift once
as a whole, provided its setting to ignore the individual gift events that follow stays on (the
default); with it off, each sub is counted twice.

## Watch streaks

Firebot's Watch Streak event (`watch-streak`) fires when Twitch announces that a viewer has
watched a number of streams in a row. It awards 100 points per stream in the streak, at most 1000,
to that viewer, with `data` of type `watch-streak` holding the count. It follows the same rules as
a support event: only a real event records anything.

## Lurk points

A viewer present in chat earns 5 points for every minute of a live stream, whether or not they
type. A Firebot timer runs the script with Lurk points on every 60 seconds. Twitch offers no
dependable join or leave signal (its chat membership messages are missing in chats of over 1,000
and may arrive late, twice or out of order), so presence is read from the chatter list:
`runRequest.modules.twitchApi.chat.getAllChatters()`. Each run pays every listed viewer for the
time since that viewer was last seen, so a viewer who leaves and returns is paid for each stay and
nothing for the time away.

The last time each viewer was seen is kept in the `lurk_seen` table of the database (`user_id`,
`seen_at`), so a Firebot restart forgets nothing. A run does this for each viewer it may award:

- Seen at most 2 minutes ago: pay the seconds since `seen_at` at 5 points a minute, rounded to
  whole points, as one record with `data` of type `lurk`, and set `seen_at` to now. The 2 minutes
  let one missed run pass without loss; they also cap what any run can pay at 10 points.
- Seen longer ago, or never: pay nothing and set `seen_at` to now. Time without a reading is not
  paid, so a stay of n minutes earns about n-1 minutes of points.
- Seen less than 30 seconds ago: change nothing. Two runs close together, such as a timer that
  fires early or two timers, cannot pay twice for the same time.

Rows of viewers who are not listed in a run, or who may not be awarded, are removed in that run,
so a later return starts a new stay. Every record of one run, and the `lurk_seen` changes, are
saved together.

The streamer account, the bot account, the Fishing bot account and the Excluded usernames of the
timer's effect earn nothing, matched as for [chat points](#chat-points).

### Known bots

An account Firebot shows with its Known Bot role earns nothing and cannot win: no chat points,
placement, lurk points, fishing points or activity, and no place in a giveaway draw. Support
events (subs, gifted subs, bits, raids and streaks) still count, because they are paid for.

A script is not told a viewer's roles, but it is given Firebot's restriction manager
(`runRequest.modules.restrictionManager`). Its Roles & Ranks restriction, set to the Known Bot role
(`viewerlistbot`) and run for a viewer's user ID, asks Firebot's own role lookup, which matches the
public bot list Firebot keeps. A viewer is a known bot when that restriction succeeds.

Each answer is kept in memory shared between runs for 24 hours, by user ID, so a viewer is looked
up once a day and a chat message from someone already checked needs no lookup. An answer that
fails or takes more than 3 seconds is not kept. What a run does with a viewer whose answer is
missing depends on what is at stake:

| Run | Viewers it checks | If the check cannot be made |
|---|---|---|
| Chat message, redemption, fishing catch | The one viewer, in 3 seconds | Treated as not a bot: a bot earns a few points |
| Lurk points | Up to 50 new viewers, together, in 4 seconds | The viewer earns nothing and gets no last-seen time this run, and is tried again next run |
| Giveaway draw or practice | Every candidate, in 5 seconds | Nothing is drawn, as when excluded usernames cannot be looked up |

A message or redemption that waits for its answer is timed from when it arrived, and a chat message
keeps its place in arrival order, so a later message with a kept answer cannot overtake it. A
draw uses only answers kept at the moment it draws: a viewer who became a candidate during the
check, with no answer, stops the draw. A lurk run that is still waiting for answers when a stream
starts or ends writes nothing, so sightings from one stream never carry into the next.

A Firebot that offers no restriction manager has no lookup, so nobody is treated as a bot there.
A lurk viewer who is a known bot is treated like any account that may not be awarded: their
last-seen time is removed.

Only a timer or a scheduled effect list awards lurk points. A command, hotkey, reward or test
button with Lurk points on changes nothing, so no viewer can trigger an award. Lurk points on the
same effect as End stream or Giveaway is an error. Twitch events ignore the parameter.

A Stream Started or Stream Ended event clears `lurk_seen`, so the next stream starts every viewer
afresh. A run that cannot confirm the stream is live leaves it alone, so a failed lookup in the
middle of a stream loses nothing. Nothing is awarded unless Twitch reports the stream live. Both the stream status and the chatter
list must arrive within 5 seconds; they are asked for together, which keeps the run inside
Firebot's 10 seconds. Firebot returns an empty chatter list when its request fails, and a run
that reads no chatters changes nothing, so a failed lookup neither pays nor forgets: the next
run pays the elapsed time if it lands within 2 minutes.

## Fishing points

[LurkBaits](https://lurkbaits.com) is a fishing game viewers play from chat. A bot account
announces each catch:

```
@SampleViewer you caught a common Salmon weighing 10.8kg worth 11 gold! You now have 68 gold
```

On the Chat Message event, a message from the Fishing bot account in this form gives the named
viewer 10 points per gold the catch is worth, at most 1000 per catch, with `data`:

```json
{ "type": "fishing", "rarity": "common", "fish": "Salmon", "weight": 10.8, "gold": 11 }
```

`weight` is in kilograms. The gold total that follows is not used.

The wording read is LurkBaits' default, so its custom chat results message has to stay off. The
article is `a` or `an`, the rarity is one word, the fish name may be several, and numbers may have
thousands separators. The announcement has to start the message. Any other message from the bot
records nothing.

Only the sender's username is compared with the Fishing bot account, ignoring case, so a viewer
typing the same text earns nothing. The bot account may be any account, including Firebot's bot
or one in Excluded usernames. It earns no chat or lurk points and cannot win a giveaway. While the
parameter is missing or empty no account is read.

Everything the account says is trusted. When it is also the account Firebot posts with, a command
whose reply begins with text a viewer supplied lets that viewer write a catch announcement.

Catches count whether or not the stream is live: the game decides when viewers can fish. The
streamer account, Firebot's bot account and the Excluded usernames of the Chat Message effect earn
nothing from a catch. As elsewhere, only a real event records anything.

### Finding the viewer

The announcement names the viewer by display name, and records are kept by Twitch user ID. A name
that can be a username is looked up on Twitch
(`runRequest.modules.twitchApi.users.getUsersByNames`). A display name in another script, such as
Japanese, differs from the username, so it is looked up in Firebot's viewer database
(`runRequest.modules.viewerDatabase.getAllUsernamesWithIds`), which also serves when Twitch does
not answer. Each lookup has 3 seconds, which keeps the run inside Firebot's 10. When neither finds
the viewer, nothing is recorded and Firebot's log says a catch was missed.

## Chat points

| Earned by | Points | `data` |
|---|---|---|
| First, second and third viewer to chat in a stream session | 500, 300, 100 | `first-chat`: place, session ID |
| Most counted messages in a stream session, awarded when it ends | 1000 | `top-chatter`: counted messages, session ID |

These are separate from the placement redemptions, and a viewer can earn both.

At most one message per viewer per minute counts: a message counts when it arrives at least 60
seconds after that viewer's last counted one. Between viewers with equal counts, the one who
reached the count first wins. One viewer wins, however few messages were counted.

The streamer account, the bot account (both from `runRequest.firebot.accounts`), the Fishing bot
account and the Excluded usernames earn nothing from chat. Excluded names are matched against username and display name,
ignoring case, surrounding spaces and a leading `@`. Exclusion applies as messages arrive, so a
name added mid-stream keeps what it has already counted. Simulated and manual chat events record
nothing.

Chat points are only earned while the stream is live. A message sent at any time also marks its
sender [active that month](#active-viewers).

## Stream sessions

A stream session is the script's own notion of one stream. It is stored in the database as it
happens and stays open through stream drops, OBS restarts and Firebot restarts, until the
streamer confirms the stream is over or raids another channel.

```mermaid
stateDiagram-v2
    [*] --> open: counted message while live
    open --> open: counted message while live
    open --> ended: streamer confirms or raids out (top chatter awarded)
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

When the Twitch Stream Ended event runs the script and a session is open, the script asks the
streamer whether the stream is over, in a dialog with two buttons and nothing to type: **Yes, end
stream** and **Cancel**. Yes ends the session and awards the points to whoever leads at that
moment. The dialog says so and names the leader at the time it opens, who can be overtaken by
chat counted while it waits. Cancelling or closing it leaves the session open, so a dropped
stream carries on where it was.

The only dialog Firebot lets a script open and hear back from is its text input dialog
(`frontendCommunicator.fireEventAsync("openGetInputModal", ...)`). The script opens it with the
input type `hidden`, which leaves the title, the message and the two buttons, and with `yes` as
the value, which the Yes button sends back unchanged. Firebot labels the other button Cancel;
only the Yes button's label can be set.

Firebot drops the effects of a script that runs longer than 10 seconds, so the run returns as
soon as the dialog is requested, and the answer is handled when it arrives: the script writes the
database and hands the OBS and chat effects to `runRequest.modules.effectRunner.processEffects`.
The answer applies to the session the dialog asked about; if that session has since closed, it
does nothing. An answer other than `yes` is noted in Firebot's log. If the end cannot be saved,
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

A raid to another channel is the streamer's own act and cannot be mistaken for a dropped
stream, so it ends the open session at once: when the Twitch Outgoing Raid Complete event runs
the script, the session is closed, the top chatter is awarded and announced, and OBS is updated,
with no dialog. The event fires when the viewers are sent, so a raid that is started and then
cancelled changes nothing. With no session open, the event does nothing. Simulating it or
firing it manually does nothing either.

The broadcast usually stays live for a moment after the raid. The session is already ended, so
chat in that time opens no new one, and the Stream Ended event that follows finds no open
session and asks nothing. A dialog still waiting from an earlier drop does nothing when
answered, because its session has closed.

A run with End stream on also ends the open session at once. It is accepted from a hotkey, or
from a command sent by the streamer account. Other triggers, including Firebot's manual test of
a command, change nothing.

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

Giveaway results are in one more table, added when the first result is saved:

```sql
CREATE TABLE IF NOT EXISTS giveaways (
  month           TEXT NOT NULL,    -- 'YYYY-MM', local time
  drawn_at        TEXT NOT NULL,
  support_counted INTEGER NOT NULL, -- 1 when support points counted
  winners         TEXT NOT NULL     -- JSON: {"top": [{userId, user, points}], "random": {userId, user, points} or null}
);
```

Who was [active in a month](#active-viewers) is in one more table:

```sql
CREATE TABLE IF NOT EXISTS viewer_activity (
  month   TEXT NOT NULL,            -- 'YYYY-MM', local time
  user_id TEXT NOT NULL,
  PRIMARY KEY (month, user_id)
);
```

`user_version` stays 1: the `points` table is unchanged, and a version of the script without
these tables reads the database and keeps them.

The script uses sql.js, SQLite compiled to WebAssembly, embedded in `leaderboard.js` so the
installed script stays one file. sql.js works on a copy of the database in memory: the script
reads the file, changes the copy, writes it to a temporary name and renames that over the
original. Loading sql.js is asynchronous, so `run` is too; everything from reading the file to
renaming happens without yielding, so two events cannot interleave.

The script runs on every chat message, and runs that arrive together are worked through one at a
time, so the last of a burst waits for all of the others inside its 10 seconds. A long history
therefore has to cost each run little:

- Two things are kept on `globalThis` between runs: the loaded sql.js, and the bytes of the last
  database the script checked or wrote. Every record is checked only when the file holds anything
  else.
- The leaderboard is added up by SQLite (`GROUP BY user_id`), and only when a run shows it. A chat
  message that earns no points adds nothing up.
- Only the giveaway reads every record out of the database. It runs when the streamer asks.

Times are compared as instants, not as text, because an imported or hand-edited history may write
them in any ISO 8601 form.

Reading and writing sit in one module: load all records, append some, and read or change the
database as one step. A change that does nothing writes nothing, so the many chat messages that
do not count leave the file alone.

If the file exists but is not a version 1 points database, the script reports an error and leaves
it untouched.

The folder name comes from the script's manifest name, so renaming the script would start a new,
empty history.

### Through the leaderboard service

While the [leaderboard service](../leaderboard-service/leaderboard-service-design.md#owning-the-history)
is running with a contract the script knows (`1`), owns the script's own data folder and offers
`read` and `update`, the script does not open `points.sqlite` itself. Every read and write of the history is
a call to the service, which holds the database in memory and saves it. The script's own storage
code is used otherwise, including when a service with another contract or folder is running, and then behaves as described in the rest of
this section.

### Importing a JSON history

When there is no database but the folder holds `points.json` (`{ "version": 1, "records": [...] }`),
the script copies every record into a new database and renames the file to
`points.json.imported`. A `points.json` that cannot be read in full is reported as an error and
left in place.

## Ranking and display

A viewer's score is the sum of their points. Equal scores rank by number of first-place
redemptions, then second, then third, then name. The top 5 are shown. The all-time leaderboard
counts every record; nothing resets.

### This month

With Leaderboard period `month`, the same ranking runs over only the records whose `at` falls in
the current calendar month in the streaming machine's local time. It is a view: no record is
changed or removed, and the all-time leaderboard stays available. Every type of record counts,
support points included. A missing parameter, or any value but `month`, means all-time, so an
effect configured without it shows the all-time leaderboard, and a bad value never stops an award
being recorded.

The period belongs to the effect that runs, so effects that update the same OBS text source need
the same period. The source is rewritten only when a run updates it, so after a month ends it
shows the old month until the next update.

The heading says which month is shown: `🏆 December Leaderboard` in OBS,
`🏆 December: 1. alice (1400) | ...` in chat, and `No points yet in December` when the month has
no records.

### All-time and shared rules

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

## Monthly giveaway

A run with Giveaway set to `current` or `previous` draws the winners for that calendar month, in
local time, and announces them in chat. It ignores Place and Leaderboard period and records no
points.

### Who runs it

| Trigger | What happens |
|---|---|
| Hotkey, or a command sent by the streamer account | The real draw: saved and announced |
| Manual (Firebot's test buttons) | A practice run: announced as practice, nothing saved, no one drawn |
| Any other trigger that is not a Twitch event | Nothing |
| Twitch event | The Giveaway parameter is ignored |

A practice run lets the streamer check the setup, the exclusions and the top three before the
real draw. It names the top three and says how many viewers would be in the random draw, so no
viewer is ever told they won something that was not saved.

Giveaway and End stream on the same run is an error, as is a Giveaway value other than blank,
`off`, `current` or `previous`.

### Who can win

A viewer's giveaway score is the sum of their points from that month that count. With Support
points count for giveaway off, only points earned by playing count: types `placement`,
`first-chat`, `top-chatter`, `lurk`, `watch-streak`, `fishing` and `quiz`. Any other type, `sub`, `sub-streak`,
`gift`, `bits`, `raid` or one added later, stays out until it is listed as play. With the parameter on, every record counts.

Paid support is left out by default because, in some places, a prize draw where paying improves
the odds is an illegal lottery. There is no cap on what anyone spends; it just does not buy a
better chance at a prize.

A viewer is eligible with a giveaway score above zero and [activity](#active-viewers) in that
month, unless they are the streamer account, the bot account, the Fishing bot account or in
Excluded usernames. Records hold display names, which
for some viewers differ from the username, so the script also asks Twitch
(`runRequest.modules.twitchApi.users.getUsersByNames`) for the user IDs behind the excluded
usernames and the Fishing bot account. Both parameters are read from the effect that runs the
giveaway.

Matching by name alone could let an excluded account win, so no one is drawn unless Twitch answers.
When the lookup fails, takes more than 3 seconds or finds none of the usernames, nothing is saved
and the bot says so:

```
The giveaway draw did not happen: Twitch could not look up the excluded usernames or the fishing bot account. Check their spelling and try again.
```

A practice run posts the same after its practice prefix. Announcing a saved result needs no
lookup. A lookup that finds some of the usernames is enough, so one misspelled name does not stop
a draw. Entries that cannot be Twitch usernames, such as localized display names, are matched by
name and not looked up. The 3 second limit keeps the run inside the 10 seconds Firebot waits for
it; a run that overran would save a draw whose announcement Firebot discards.

### Active viewers

A viewer is active in a month when they sent a chat message or redeemed channel points in it.
Only active viewers can win, in the top places and in the random draw. This keeps viewer-list
bots, which sit in chat and collect lurk points, from winning. Activity changes nothing else:
everyone earns the same points and appears on the leaderboard as before.

Any chat message counts: while the stream is live or not, a command, or a message too soon after
the last to earn chat points. Any channel point redemption counts, whether it redeems one of the
streamer's rewards or one of Twitch's own (highlighting a message, sending one in sub-only mode,
unlocking or modifying an emote), and whether it is later fulfilled or refunded.

The script runs on the Chat Message event and on each of Firebot's six redemption events
(`channel-reward-redemption` and the five `channel-reward-redemption-*` events for Twitch's own
rewards). The first of these in a month saves a row in `viewer_activity`; later ones write
nothing. The streamer account, the bot account, the Fishing bot account and excluded usernames
get no row, since they cannot win. Simulated and manual events record nothing.

A first message of the month is saved only once Twitch says whether the stream is live. A draw
waits for the messages that have already arrived, so none of their senders is left out of it.

Records that already show a viewer chatting or redeeming count too: a `placement` or
`first-chat` record in the month, or a stream session message last counted in it. A month played
before activity was recorded can still be drawn, from those viewers.

### Winners

The first three eligible viewers, in leaderboard order, win by score. One more is drawn from all
the other eligible viewers, each with the same chance whatever their score, using
`crypto.randomInt`. With three or fewer eligible there is no random draw.

```
🎉 November 2026 giveaway winners! 1st alice (2400 pts) | 2nd bob (1100 pts) | 3rd carol (900 pts) | Random draw: dave
```

A practice run posts:

```
🧪 Practice only, nothing saved. November 2026 giveaway: 1st alice (2400 pts) | 2nd bob (1100 pts) | 3rd carol (900 pts) | Random draw: 1 of 4 other viewers
```

With no one eligible, nothing is saved and the message (after the practice prefix on a practice
run) is:

```
No one is eligible for the November 2026 giveaway: winners need points and a chat message or channel point redemption that month
```

### Saved results

A draw is saved before it is announced. Running the giveaway again for the same month announces
the saved winners, marked with the date they were drawn (`giveaway winners (drawn 1 December
2026)!`), whatever has happened to the records or parameters since. This holds for the current
month too: a draw made before the month is over stays the result.

To draw again, the streamer sends the command with the word `redraw` after it (`!giveaway
redraw`). It is typed each time, so no setting can be left on that re-rolls every run. A hotkey
cannot redraw. Earlier results stay in the database; the newest one for a month is the result.

## Effects

The script returns Firebot effects: `firebot:obs-set-source-text` with `textSource: "static"`,
and `firebot:chat` sent by the bot account. Field names are taken from the Firebot
5.67.0 source.

## Timing log

Each run writes one line to Firebot's log giving what ran it, whether it succeeded, how long it
took in total and in the database, and how many records there are, so a slowdown can be seen and
placed. A chat message or redemption event that changes nothing writes no line, so chat does not
flood the log. The
line carries no viewer names or IDs.

## Firebot setup file

Using the script takes a dozen or more triggers, each with the same effect and slightly different
parameters. `firebot/leaderboard/leaderboard.firebotsetup` is a Firebot setup file that creates
them in one import (File > Firebot Setups > Import Firebot Setup). It is plain JSON, checked in
as written, and tested against the script's parameter definitions. It keeps its import questions so it can be imported on its own; the installer answers them and opens Firebot on it (see the installer design).

| Component | Contents |
|---|---|
| Event set | One active set named `Leaderboard` holds every event below; none sit on the main list |
| Events | One per Twitch event the script reads: Chat Message, Stream Started, Stream Ended, Outgoing Raid Complete, Sub, Sub Gifted, Community Subs Gifted, Cheer, the three bits power-ups, Incoming Raid, Watch Streak, and the six channel point redemption events |
| Lurk points timer | Every 60 seconds while live, with Lurk points on; needs no chat activity |
| Tag | The four commands carry a `Leaderboard` tag |
| `!leaderboard` command | All-time leaderboard in chat, and updates OBS |
| `!monthly` command | This month's leaderboard in chat only |
| `!endstream` command | End stream; streamer only |
| `!giveaway` command | Last month's giveaway, support points not counted; streamer only |
| Reward event | One: an unfiltered channel point redemption event, running the script with Place 1; the script recognises the `First?` reward by its title |

Every effect runs `leaderboard.js` and carries all of the script's parameters. Every effect that
updates OBS uses the all-time period, so the text source never switches between periods;
`!monthly` names no text source for the same reason. The streamer-only commands carry a Firebot
permission restriction for the Streamer role with no failure message, on top of the script's own
check.

### Event set and tag

The events live in `components.eventGroups` with a fixed set id, so importing again replaces the
set wholesale and Firebot takes any copies of those events off the main list. A setup can put a
tag's id on a component but cannot define the tag: definitions live in the profile's
`sort-tags.json`. The file therefore lists the commands' tag under a top-level
`streamScriptsSortTags` key, which Firebot ignores and the installer adds to `sort-tags.json`
(see the installer design). Imported by hand without the installer, the commands carry the tag id
but show no tag until one with that id exists.

### Import questions

| Question | Filled in with | Goes into |
|---|---|---|
| OBS text source name | `Leaderboard` | Every effect that updates OBS |
| Excluded usernames | Empty | The Chat Message event, the redemption events, the lurk points timer and the `!giveaway` command |
| Fishing bot account | Empty | The Chat Message event, the redemption events, the lurk points timer and the `!giveaway` command |

Firebot replaces each question's token in every string of the components, and refuses to import
while any question has no answer. It applies a `defaultAnswer` only when that is not empty, so
the excluded usernames and fishing bot questions carry `"answer": ""` to be answered from the
start.

### Channel point rewards

A setup cannot hold channel point rewards. The setup holds one unfiltered redemption event with
Place 1, and the script places a viewer only when the redeemed reward's name is the `First?`
reward's title, so the streamer creates the reward on Twitch and pastes nothing into it. A reward
whose effects were pasted by hand would award twice, once from its own effect and once from the
event. The setup asks nothing about the name; Twitch's own limits of 10 redemptions per stream and one
per viewer are still set on the reward there. The
[placement rewards](../placement-rewards/placement-rewards-design.md) design describes the
optional creation of the reward by the leaderboard service, which sets those limits itself.

The script treats a redemption event that carries Place 1, 2 or 3 as a redemption of the
`First?` reward: it works out the viewer's place from the placements already recorded since the
stream went live, records it, skips a redemption ID it has recorded, shows the board and tells the
viewer their place in chat. A viewer who already has a place in the stream gets nothing. The event
carries the same excluded usernames and Fishing bot answers as the others, so an excluded account
that redeems the reward earns nothing and is not recorded as active. A redemption event without a
place only records that the viewer was active.

### Importing again

Firebot matches commands, events, event sets and timers by ID. Every component keeps its ID
across releases, so importing a newer file replaces the components in place, discarding any
edits made to them. Triggers made by hand have other IDs and stay beside the imported ones, so a
hand-made event for the same Twitch event awards its points twice.

The file holds no hotkeys: a hotkey has to carry its key combination, so each import would
replace the key the streamer had chosen.

## Build and delivery

The source lives in `firebot/leaderboard/`, built and tested like the countdown scripts. One
release carries every script under `firebot/`, and the setup file.

## Decisions & Alternatives

| Decision | Chosen | Alternatives Considered | Rationale |
|----------|--------|------------------------|-----------|
| What is stored | One record per award | Running totals per viewer | History supports later views such as streaks or monthly leaders |
| Storage | SQLite file through sql.js | A JSON file; better-sqlite3; a hosted database | Queryable with ordinary SQLite tools. better-sqlite3 is native code that must match Firebot's runtime, and a hosted database needs an account and a connection mid-stream |
| Who opens the file | The leaderboard service when it meets the conditions in [Through the leaderboard service](#through-the-leaderboard-service), else the script | Always the script | One owner of the file can hold an award it cannot yet save and save it again, and can serve the history to a web page without a second copy being read from disk |
| Scoring | Points saved on the record | Calculated from the place when displayed | Other event types carry their own value, and past awards keep theirs |
| Viewer identity | Twitch user ID | Username | Viewers can change their name |
| How the place is known | Script parameter | Reading the reward name | Rewards can be named and renamed freely |
| Bits rounding | Full hundreds only | Proportional points | Matches the advertised rate and keeps scores round |
| Replayed events | Count again | Guessing duplicates from matching amounts and times | A guess would also drop two real identical cheers |
| One script or two | One, with Place 0 for showing | A separate show script | Shares storage and ranking with no duplicated setup |
| When a stream ends | The streamer confirms | The offline event or a timeout ends it | A dropped stream looks exactly like a finished one |
| Raiding out | Ends the stream without asking | Ask as for the stream ended event | A raid is the streamer's own deliberate end to the stream, and a drop cannot cause one |
| Which raid event | Outgoing Raid Complete | Outgoing Raid Started | A raid cancelled during its countdown would otherwise close a stream that carries on |
| A session never confirmed | Expires with no award | Award it automatically; ask before opening the next | Nothing is awarded without the streamer's say, and the next stream's first chatters cannot wait for an answer |
| Expiry gap | 8 hours from last counted message to the next stream's start | A calendar day; a shorter gap | Outlasts any technical difficulty, and is shorter than the gap between daily streams |
| Chat while offline | Not counted | Counted into an open session | Chat between streams would keep an old session looking current |
| Slow "live" status at stream start | Trust the Stream Started event for 5 minutes | Count all chat for a while; wait for Twitch | The event is Twitch's own signal, and the window closes before a stale one can matter |
| Which broadcast was ended | The ended session's last counted message against the stream's start | The time the streamer ended it | A late End stream for the previous stream must not silence the current one |
| Failed save after the dialog | Firebot error popup | A bot message in chat | Only the streamer needs to know |
| Minute rule | 60 seconds since the viewer's last counted message | Clock minutes | Two messages a second apart never both count |
| Top chatter tie | Whoever reached the count first | All tied viewers get the award | One award per stream, decided without chance |
| Confirmation | Firebot's input dialog with its text box hidden | The same dialog with `yes` to save; Firebot's own confirm dialog; a chat command only; a Firebot notification | Two buttons and nothing to type. Firebot's confirm dialog can only be opened from inside its window, not by a script |
| Fallback command | Streamer account only | Leave restriction to Firebot's command settings | A viewer cannot end the stream even if the command is left unrestricted |
| Session storage | Extra tables, `user_version` 1 | A separate file; version 2 | One file to back up, and older script versions still read it |
| Which month a record is in | Local time of its `at` | UTC; the stream it was earned in | Matches the calendar the streamer and their prizes go by. A top chatter award confirmed after midnight on the last day counts in the new month |
| Choosing the period | A parameter on each effect | A second script; one global setting | Lets a command show the month while another shows all-time |
| All-time heading | `🏆 Leaderboard`, with only the month view naming its period | `🏆 All-time Leaderboard` | A configured effect with no period looks the same as it always has |
| Support points on the month leaderboard | Shown | Leaderboard follows the giveaway's rule | The leaderboard thanks everyone for everything; only prizes are restricted. The two can order viewers differently |
| What counts for prizes by default | A list of play types | Every type but the four support types | A new type cannot affect prize odds by accident |
| Ties for the top three | Leaderboard order | Random choice; extra prizes | The winners match what viewers see on screen |
| Who counts as a real viewer | A chat message or a channel point redemption that month | Any points; a minimum number of messages; a list of known bots | Viewer-list bots do neither, and a person needs to do it only once |
| Redemptions that count | All, through Firebot's redemption events | Only the rewards the script is on | A viewer who redeems anything is there, and the events need no setup per reward |
| Activity storage | One row per viewer per month | Reading it from point records alone | Chat offline, commands and most redemptions earn no points, and one row costs one write a month |
| Random draw odds | Equal for everyone outside the top three | Weighted by points | Everyone who took part has the same chance |
| Redraw | The word `redraw` after the streamer's command | A Redraw parameter; deleting the row by hand | A parameter left on would re-roll on every run |
| Practice run | Manual triggers, naming no random winner | A Practice parameter; manual triggers do nothing | Firebot's test button is where a streamer tries things, and nothing needs switching back |
| Excluded usernames cannot be looked up | No draw | Draw, matching by name only | A prize given to an excluded viewer is harder to undo than running the draw again |
| Replaced results | Kept | Overwritten | The streamer can show what was drawn and when |
| How the setup file is made | Checked-in JSON, verified by tests | Generated at build time | What ships is what is reviewed, and the IDs are visibly fixed |
| Rewards | One unfiltered redemption event; the script compares the reward name with the service's reward title | A reward name filter filled in at import; preset effect lists to paste into each reward | The title can be changed on the settings page, so a name copied into Firebot at import goes stale and the redeem silently does nothing. Nothing to paste or keep in step |
| Hotkeys | Left out | Imported with no key | Importing again would wipe the chosen key |
| Who triggers a lurk award | A Firebot timer, imported by the setup file | An interval inside the script | Firebot reloads the script on every run and only runs it from a trigger, and a timer is visible and can be switched off |
| How a lurk run is recognised | A Lurk points parameter, accepted from timers | Any timer run | A timer that posts the leaderboard in chat keeps doing that |
| How presence is known | The chatter list, read every minute | Twitch join and leave messages; Firebot's own online list | Twitch drops join and leave messages in large chats and delivers them late or twice, and Firebot's list only follows Twitch's list every 5 minutes |
| What a run pays | Time since the viewer was last seen, at 5 points a minute | A flat 5 points per run | A late or missed timer run neither overpays nor loses time |
| Last time a viewer was seen | A `lurk_seen` table | The `lurk` records; memory | A viewer's first sighting has no record to read it from, and memory is lost on restart |
| Where Known Bot comes from | Firebot's own role check, through the restriction manager | Downloading the same bot list in the script; learning flags from chat messages | The verdict is Firebot's, with no second list or outside call, and it covers viewers who never chat |
| Keeping Known Bot answers | 24 hours in shared memory, by user ID | Asking on every run | A lookup may cost a Twitch call, and roles of a viewer rarely change within a day |
| A viewer whose check cannot be made | Depends on the run: counted, skipped for now, or no draw | One rule for all | A chat message is cheap to over-award, a lurk clock can wait a minute, and a giveaway prize cannot be taken back |
| Gaps in readings | Over 2 minutes pays nothing and restarts the clock | Pay the whole gap | A restart or failed lookup is indistinguishable from the viewer having left |
| Runs close together | Under 30 seconds since last seen changes nothing | A fixed time between runs for everyone | It is checked per viewer, so a timer that fires slightly early loses nothing and the same minute is never paid twice |
| Totals | Added up by SQL when shown | Reading every record into the script; stored running totals | Reading every record takes most of a run on a long history, and stored totals could disagree with the records |
| Extra indexes | None | Indexes on `user_id`, `type` or `at` | Each write saves the whole file, so a larger file costs every counted message more than an index saves when the leaderboard is shown |
| Lurk records | One per viewer per run | One per viewer per stream, updated | Every award is a record, so month views and corrections need nothing special |
| After the streamer ends a stream that is still live | Lurk points continue | Stop with the session | Lurk points follow the broadcast, not chat activity |
| A resub streak of 1 | Earns 100 | Bonus only from 2 | It is a shared streak, and the rate is per month |
| Naming the fishing bot | An import question, empty by default | A default account name | The account differs for every streamer |
| Reading catches | The bot's chat message | A LurkBaits integration | The announcement is already in chat and needs no account or key |
| Which gold counts | The catch's worth | The viewer's total | Points are for what was just caught |
| Viewer lookup | Twitch, then Firebot's viewer database | Matching names in the point history | Finds a viewer on their first catch |
| Fishing outside a live stream | Counts | Live only | The bot only announces catches the game allowed |
| Watch streak points | Play | Support | Watching costs nothing |
| `!monthly` and OBS | Chat only | Updating the same text source | One source shows one period |
| OBS period in the setup | All-time, not asked | An import question | One less question; the streamer can change it on the effects |

## Open Questions & Future Decisions

### Deferred
1. Other point events, and views over the history.
2. Correcting or removing a record means editing the database with a SQLite tool. This includes
   awarding the top chatter of an expired session.
3. Messages from a shared chat session count like any other.
4. The dialog is not reopened after a Firebot restart; the next Stream Ended event or the End
   stream fallback closes the session.
5. The giveaway does not check for an open stream session, so a draw made before the stream is
   ended leaves out that stream's top chatter award.
6. Lurk points add a record per viewer every minute. Each run that writes saves the whole
   file, so its cost still grows with the history, and at some size a burst of chat would need the
   records moved or summarised.
7. Excluding someone after a draw takes effect only on a redraw, which also picks the random
   winner again.
