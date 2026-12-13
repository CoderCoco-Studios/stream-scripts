---
parent: high-level-design
prefix: LBP
---

# Leaderboard page

## Context and Design Philosophy

The leaderboard's points history is a database file on the streaming machine, and until now the
only ways to see standings were the OBS text source and a chat command. The streamer wants to
open the standings in a browser at any time: a top 5 at a glance, and a fuller view showing
everyone and where their points came from.

The page only reads. It never records, changes or repairs the history, so a fault in the page
cannot cost a viewer a point. It holds no state of its own, so it is always as current as the
database, and it needs nothing from the streamer except to turn it on once.

Firebot's web server accepts connections from the whole network, not only the streaming machine.
The page is for the streamer, so it answers only requests that come from the streaming machine
itself.

## The script

One Firebot startup script, `leaderboard-page.js`, with no parameters. Firebot runs a startup
script once when it launches, and a route the script registers stays available until Firebot
closes. The leaderboard script cannot serve the page, because Firebot loads it afresh for each
event and nothing it starts outlives the run.

The streamer adds it once in Firebot's Settings > Scripts > Startup Scripts. The setup file does
not add it, because the setup file creates events, commands and timers, not startup scripts.

It registers two `GET` routes on Firebot's web server, under the prefix `leaderboard`:

| Address | View |
|---|---|
| `/integrations/leaderboard/` | Top 5 |
| `/integrations/leaderboard/details` | Detailed |

The address begins with `http://localhost:` and Firebot's web server port, which is 7472 unless
the streamer changed it in Firebot's settings.

## Where the data is

Firebot gives each script its own data folder, named after the script's manifest name. The page
script's folder is therefore not the leaderboard script's. The page finds `points.sqlite` in the
leaderboard script's folder, a sibling of its own under the profile's `script-data` folder, named
by normalising the leaderboard script's manifest name the way Firebot does. The name is one
constant used by both scripts, so renaming the leaderboard script cannot leave the page looking
in the wrong place.

## Who may ask

A request is answered only when it comes from the streaming machine: its source address is a
loopback address (`127.0.0.1`, `::1` or `::ffff:127.0.0.1`) and its `Host` header names
`localhost`, `127.0.0.1` or `[::1]`. The second test stops a web page the streamer has open in a
browser from reading the leaderboard through a hostname that has been made to point at the
streaming machine. Anything else gets a plain `403` with no leaderboard data and no viewer names.

## Reading the history

Each request reads `points.sqlite` afresh and closes it, so nothing is cached and an award shows
on the next load. The leaderboard script saves by writing a temporary file and renaming it over
the original, so a request sees either the old file or the new one, never half of one.

The page never writes. It also never repairs, imports or creates anything: it does not create the
data folder, does not import a JSON history, and does not add the tables the leaderboard script
adds. With no `points.sqlite` it shows `No points yet`. A database it cannot open or query gets a
`503` page that says the leaderboard could not be read and tries again shortly; the failure is
logged to Firebot's log without viewer names or IDs, and no earlier result is shown in its place.

## Ranking

Viewers are ranked as the leaderboard ranks them: by total points, then by first-place
redemptions, then second, then third, then by name (see the leaderboard design,
[Ranking and display](../leaderboard/leaderboard-design.md#ranking-and-display)). A viewer is
shown under their most recent name. This month is the current calendar month in the streaming
machine's local time, and it counts every type of record.

## Top 5 view

Two lists side by side, all-time and this month, each the top 5 with rank, name and points. The
month list is headed with the month's name. A list with no records says `No points yet` (all-time)
or `No points yet in <month>`. The page links to the detailed view.

## Detailed view

One table of every viewer in the chosen period, best first. The period is chosen with the `period`
query parameter, `all-time` or `month`; a missing parameter or any other value means all-time, and
links on the page switch between the two. Each row shows:

- rank, name and total points;
- points by kind of event, in six columns, with the types of record each column adds up:

| Column | Types of record |
|---|---|
| Placements | `placement` |
| Chat | `first-chat`, `top-chatter` |
| Lurk | `lurk` |
| Fishing | `fishing` |
| Streaks | `watch-streak`, `sub-streak` |
| Support | `sub`, `gift`, `bits`, `raid` |

- the number of first, second and third place redemptions.

A record of any other type, such as one a later version of the leaderboard script adds, counts in
an Other column, so each row's columns always add up to its total. The table has an Other column
only when some viewer in the period has such a record.

## Page behaviour

Each view is a complete HTML page built on the server. It has no script, and it refreshes itself
by asking the browser to reload every 10 seconds. Every viewer name, and every other piece of text
that comes from the history, is escaped, because a viewer chooses their own display name. Each
response is sent with a content security policy that allows nothing but the page's own inline
style, and with no caching, so a reload always reads the database.

## Build and delivery

The source is `firebot/leaderboard/src/page.ts`, in the leaderboard package so that it shares
SQLite, the ranking and the record types with the leaderboard script. It builds to
`leaderboard-page.js` beside `leaderboard.js` and is released and installed with it. Its manifest
name is `Leaderboard Page`, with `startupOnly` set.

## Decisions & Alternatives

| Decision | Chosen | Alternatives Considered | Rationale |
|----------|--------|------------------------|-----------|
| How the page is served | A startup script registering routes on Firebot's web server | A snapshot file rewritten after each award; a separate program | A route is always current and needs no port, process or file for the streamer to manage. A snapshot is stale between awards and cannot be refreshed from a file in a browser |
| One script or two | A separate startup script | The leaderboard script also registering the routes | Firebot loads the leaderboard script afresh for each event, so a route it registered would have to be registered again every time, and a startup script is the only kind Firebot starts once |
| Who may ask | Requests from the streaming machine only | Anyone on the network | The page is for the streamer, and the list of every viewer and their points is not for the rest of a home network |
| Host header check | Required, alongside the source address | Source address alone | A browser page can make the streaming machine look like the source of a request that names a hostname it does not control |
| Reading the history | Its own read of the file, never writing | Reusing the leaderboard script's store functions | Those create the data folder, import a JSON history and add tables. A page that can write can lose a viewer's points |
| Updating the view | The browser reloads every 10 seconds | A script that polls; a push connection | Server-built HTML needs no script, and a reload is also what recovers from a failed read |
| Detail columns | Six groups plus Other | One column per type of record; no breakdown | Eleven types is too wide for a table, and Other keeps every row summing to its total when a type is added |
| Month and ranking | Same as the leaderboard | Own rules for the page | The page must never disagree with what OBS and chat show |
| Where the script is added | By the streamer, once, in Firebot's settings | In the setup file | The setup file does not create startup scripts |
| Failure on read | A 503 page, nothing shown from before | The last good result | Old standings presented as current mislead, and the next reload recovers |

## Open Questions & Future Decisions

### Deferred
1. Past months, and a view of one viewer's history.
2. A page for OBS: a transparent background and a layout sized to a browser source.
3. Showing the page to others, which would need somewhere outside Firebot to serve it from and a
   decision on publishing viewer names.
4. On Windows, renaming over a file fails if another program has it open. The page holds the file
   only while reading it, but a request that lands at the moment the leaderboard script saves
   could make that save fail.
