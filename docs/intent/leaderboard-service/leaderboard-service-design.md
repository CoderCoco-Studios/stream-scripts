---
parent: high-level-design
prefix: LBS
---

# Leaderboard service

## Context and Design Philosophy

The leaderboard's points history is a database file on the streaming machine. Firebot loads the
leaderboard script afresh for every event, so each run opens the file, reads all of it, and
writes all of it back if it changed. That is fine for one run at a time, but it leaves the file
with no single owner: anything else that wanted the standings, such as a web page, would open and
parse the whole file again for itself, and a save that fails because another program has the file
open fails the viewer's award with it.

The leaderboard service is a startup script that Firebot starts once and keeps running. It is
the one owner of the history while Firebot runs: it holds the database in memory, the leaderboard
script reads and writes through it, and it serves a read-only web page of the standings from the
same copy. The streamer wants to open the standings in a browser at any time: a top 5 at a glance,
and a fuller view of everyone and where their points came from.

A viewer's award is never lost to a locked file, so the service keeps what it could not save and
saves it again. The page only reads, so a fault in it cannot change the history.

Firebot's web server accepts connections from the whole network, not only the streaming machine.
The page is for the streamer, so it answers only requests that come from the streaming machine
itself.

## The script

One Firebot startup script, `leaderboard-service.js`, with no parameters. Firebot runs a startup
script once when it launches, and what it sets up stays until Firebot closes. The leaderboard
script cannot be the owner, because Firebot loads it afresh for each event and nothing it starts
outlives the run.

The installer registers it as a startup script in the Firebot profile (see the installer's
[startup scripts](../installer/installer-design.md#startup-scripts)). The setup file does not,
because the setup file creates events, commands and timers, not startup scripts. When the
installer could not register it, the streamer adds it once by hand in Firebot's Settings >
Scripts > Startup Scripts (Firebot 5.66 and earlier) or under Plugins (Firebot 5.67 and later). The installer registers it for Firebot 5.67 and later only.

The service does two things: it [owns the history](#owning-the-history), and it
[serves the page](#the-page).

## Owning the history

Firebot loads every script into one process, so scripts share `globalThis`. When it starts, the
service puts one object on `globalThis` under the key `Symbol.for("stream-scripts.leaderboard.service")`:

| Member | Meaning |
|---|---|
| `contract` | The version of this object's shape, `1` |
| `dataDir` | The folder whose history the service owns |
| `read(dataDir, fn)` | Runs `fn` on the in-memory database and returns its result |
| `update(dataDir, fn)` | Runs `fn` on the in-memory database; when `fn` returns something other than `undefined`, saves the database and returns that result |

These two calls have the same shape as the leaderboard script's own `readStore` and `updateStore`,
so each of the script's reads and writes is one call to the service. `fn` is synchronous, so each
call finishes before any other call starts, and a call sees every earlier call's changes.

### Saving

A change is saved straight away: the service writes a temporary file and renames it over
`points.sqlite`, as the leaderboard script does today, so a save that fails midway cannot
truncate the history. If the save fails, for example because another program has the file open,
the call still succeeds: the change stays in the service's memory and is shown by every later
read, and the service tries again every 5 seconds until the save works. Each failed attempt is
logged to Firebot's log, without viewer names or IDs.

### Changes made to the file by someone else

Before each call the service compares the file's size and modification time with those of the
file it last loaded or saved. If they differ and nothing is waiting to be saved, it loads the file
again, with the same checks as a first load, so an award is never saved over a correction the
streamer made in a SQLite tool. If they differ while a change is waiting to be saved, the service
does not save over the file: it logs an error and keeps the change in memory.

### First load

The service loads the database from the file when first asked, not when Firebot starts, so
starting Firebot takes no longer. The load is the leaderboard script's own: it refuses a database
that fails the record check, and imports a JSON history if that is all the folder holds. A load
that fails leaves nothing loaded, so the next call tries again and reports the same error.

### Calls from the leaderboard script

When the object is on `globalThis`, its `contract` is `1` and `dataDir` is the folder the script
was given as its `scriptDataDir`, the script's reads and writes go through it. Otherwise, such as
when the startup script was never added, the script opens the file itself exactly as it does
without a service. An object with a `contract` the script does not know is ignored and logged
once, so a partly updated install keeps working.

## Where the data is

Firebot gives each script its own data folder, named after the script's manifest name. The
service's folder is therefore not the leaderboard script's. The service owns `points.sqlite` in
the leaderboard script's folder, a sibling of its own under the profile's `script-data` folder,
named by normalising the leaderboard script's manifest name the way Firebot does. The name is one
constant used by both scripts, so renaming the leaderboard script cannot leave the service
looking in the wrong place. The service creates the folder and file only when a call writes.

## The page

The service serves the plugin's [one application](../web-ui/web-ui-design.md#one-application) under the prefix `stream-scripts`, and registers its own routes under the prefix `leaderboard`: the data, the overlay, the former page address and the `placement` route in both methods:

| Address | Answer |
|---|---|
| `/integrations/stream-scripts/`, `quiz`, `settings` and any later path | The application: a small HTML shell (the wildcard route comes after the files) |
| `/integrations/stream-scripts/app.js`, `app.css` | The application's script and stylesheet |
| `/integrations/leaderboard/` | A redirect to the application |
| `/integrations/leaderboard/overlay`, `overlay.js`, `overlay.css` | The [OBS overlay](../web-ui/web-ui-design.md#the-obs-overlay): this month's top 5 on a transparent background, from the same `data` |
| `/integrations/leaderboard/data` | The standings, as JSON |
| `/integrations/leaderboard/placement` | `GET` the placement reward's settings as JSON; `POST` a form to change them (see [placement rewards](../placement-rewards/placement-rewards-design.md#changing-the-settings-on-the-page)) |

The application is a React interface built from the shared [web UI](../web-ui/web-ui-design.md) package
and embedded in the service script. Its Standings section fetches `data`, shows the standings as podium cards for
the top three and a table, and lets the streamer switch between this month and all time and
between the top 5 and everyone. The service also adds a Stream Scripts page to Firebot's sidebar that shows the application, where Firebot lets a script do so. How it looks and behaves, and how it is delivered and secured,
is the web UI design's; this section covers what the service answers.

The address begins with `http://localhost:` and Firebot's web server port, which is 7472 unless
the streamer changed it in Firebot's settings.

### Who may ask

A request is answered only when it comes from the streaming machine: its source address is a
loopback address (`127.0.0.1`, `::1` or `::ffff:127.0.0.1`) and its `Host` header names
`localhost`, `127.0.0.1` or `[::1]`. The second test stops a web page the streamer has open in a
browser from reading the leaderboard through a hostname that has been made to point at the
streaming machine. Anything else gets a plain `403` with no leaderboard data and no viewer names.

### Reading

Every route only calls `read`, with these exceptions: a `POST` to `placement` writes the placement reward
settings file and nothing else; a `POST` to `clear` empties the history after saving a copy; and a request
for `data` may start the Known Bot check, which later adds Known Bots to the history's list and nothing
else. No other route records or repairs anything or writes anything, except that when a read is the
service's first load and the folder holds only a JSON history, that load imports it, as any first call does. With no history, `data` holds no viewers. A read that
fails gets a `503` JSON answer that says the leaderboard could not be read; the failure is logged
without viewer names or IDs, and no earlier result is shown in its place. The page itself, the
script and the stylesheet read nothing, so they load even when the history cannot be read.

### Ranking

Viewers are ranked as the leaderboard ranks them: by total points, then by first-place
redemptions, then second, then third, then by name (see the leaderboard design,
[Ranking and display](../leaderboard/leaderboard-design.md#ranking-and-display)). A viewer is
shown under their most recent name. This month is the current calendar month in the streaming
machine's local time, and it counts every type of record.

### Standings

`data` holds the name of the current month and two periods, all-time and this month. Each period
has its column titles and every viewer in it, best first. A viewer has a name, total points,
their number of first, second and third place redemptions, and their points by kind of event in
seven columns, with the types of record each column adds up:

| Column | Types of record |
|---|---|
| Placements | `placement` |
| Chat | `first-chat`, `top-chatter` |
| Lurk | `lurk` |
| Fishing | `fishing` |
| Quiz | `quiz` |
| Streaks | `watch-streak`, `sub-streak` |
| Support | `sub`, `gift`, `bits`, `raid` |

A record of any other type, such as one a later version of the leaderboard script adds, counts in
an Other column, so each viewer's columns always add up to their total. A period has an Other
column only when some viewer in it has such a record. A period with no records holds no viewers.

### Known Bots

Accounts Firebot shows with its Known Bot role earn nothing, but accounts that earned points
before that rule existed still hold records, and they would otherwise sit in the standings. The
history keeps a list of viewer IDs that Firebot has reported as Known Bots (a `known_bots` table
beside `points`). The ranking leaves every listed viewer out, so the standings page, its podium,
the overlay and the chat commands all agree, and no record is deleted: a viewer taken off the list
by hand returns with their points.

The list is filled by a check the service runs when the standings are requested, at most once a
minute. It asks Firebot about viewers with records that Firebot has not answered for within the
last day, up to 50 at a time, and adds those that are Known Bots. The check never delays an answer:
the standings are answered at once, and a bot found by the check disappears at the page's next
refresh. Where Firebot offers no way to check, nobody is listed.

### Clearing the leaderboard

A `POST` to `clear` empties the leaderboard for a streamer who has been testing. It is refused
unless the page that sent it was served by this server and the form says `confirm=clear`. Before
deleting anything it saves a copy of the whole history in the data folder, named
`points-before-clear-` and the local date and time, so a mistaken clear can be undone by putting
that file back as `points.sqlite` while Firebot is closed. If the copy cannot be written, nothing is deleted. The clear removes
every points record and the stream, chatter, lurk and activity records that count towards them,
so the First? places and the monthly lurk count start again too. It keeps the list of Known Bots.
Practice mode's own wipe is separate and touches only practice data.

## Build and delivery

The source is `firebot/leaderboard/src/service.ts`, in the leaderboard package so that it shares
SQLite, the store, the ranking and the record types with the leaderboard script. It builds to
`leaderboard-service.js` beside `leaderboard.js` and is released and installed with it. Its
manifest name is `Leaderboard Service`, with `startupOnly` set.

## Decisions & Alternatives

| Decision | Chosen | Alternatives Considered | Rationale |
|----------|--------|------------------------|-----------|
| Who owns the history | One long-lived startup script that other scripts call | Every script opening the file itself; the page reading the file on each request | One owner means one copy to keep consistent, one place that saves, and no page that re-reads and re-parses the whole file every refresh |
| How scripts reach the service | An object on `globalThis` | A local network call to the service; a file the scripts watch | Firebot loads every script into one process, so a call is a function call: no port, no serialising, and a result the caller can use in the same run |
| Calls are synchronous | `fn` runs to completion inside the call | An asynchronous queue | Each call already finishes before another can start, and the script's existing code relies on a read-then-write being uninterrupted |
| A failed save | The call succeeds, the change stays in memory, the save repeats every 5 seconds | Fail the call, as the script does without a service | A locked file is almost always brief, and a viewer's award should not be the price of it. The cost: a change not yet saved when Firebot closes is lost |
| File changed by someone else | Reload when nothing is waiting to be saved; refuse to save over it when something is | Always overwrite; always reload and drop waiting changes | Keeps a correction made in a SQLite tool, and drops no award |
| Without the service | The leaderboard script opens the file itself, as before | The script requires the service | An install without the startup script, or with a half-updated one, keeps awarding points |
| Unknown contract | Ignored and logged once | Fail | A partly updated install should degrade, not stop |
| When the database loads | When first asked | When Firebot starts | Starting Firebot is not slowed, and a bad file is reported when someone needs the history |
| Where the page lives | In the service | A third script | The service already holds the data and a web route is the only extra, so a third script would need its own way to reach the service |
| Who may ask | Requests from the streaming machine only | Anyone on the network | The page is for the streamer, and the list of every viewer and their points is not for the rest of a home network |
| Host header check | Required, alongside the source address | Source address alone | A browser page can make the streaming machine look like the source of a request that names a hostname it does not control |
| Updating the view | The page fetches `data` every 10 seconds | Reloading the page; a push connection | Firebot's route API answers requests only, and the page keeps its state and the last good view when a read fails |
| Detail columns | Six groups plus Other | One column per type of record; no breakdown | Eleven types is too wide for a table, and Other keeps every row summing to its total when a type is added |
| Month and ranking | Same as the leaderboard | Own rules for the page | The page must never disagree with what OBS and chat show |
| Where the script is added | The installer registers it in the profile while Firebot is closed; the streamer adds it by hand only when it could not | Only by the streamer in Firebot's settings; in the setup file | One command should leave the service running with nothing to click. The setup file does not create startup scripts, and the by-hand route stays as the fallback when the profile's files cannot be changed safely |
| The page as first caller | Its first load imports a JSON history like any other | The page never writes, and reads the JSON without importing it | The import is a one-time move to the database, and one load path is simpler than a read-only second one |
| Guarding the file | Firebot owns the file while it runs; the streamer edits it only with Firebot closed, and the checks for changes made by someone else stay as a safety net | An exclusive lock on the file | Node offers no supported file lock on Windows, and a lock would have to be released for every rename, since Windows will not rename over a file held open |
| Failure on read | A 503 page, nothing shown from before | The last good result | Old standings presented as current mislead, and the next reload recovers |

## Open Questions & Future Decisions

### Deferred
1. A change that could not be saved is lost if Firebot closes before the save works. Saving when
   Firebot closes, or keeping a second copy of unsaved changes on disk, would close the gap.
2. When the file is changed by someone else while a change is waiting to be saved, the service
   keeps the change in memory and does not save, so it is lost on restart. Merging the waiting
   records into the new file, since records are appended, would avoid that.
3. Past months, and a view of one viewer's history.
4. Showing the page to others, which would need somewhere outside Firebot to serve it from and a
   decision on publishing viewer names.
5. If Firebot reloads the startup script while running, the object on `globalThis` is replaced
   and changes waiting to be saved belong to the old copy.
