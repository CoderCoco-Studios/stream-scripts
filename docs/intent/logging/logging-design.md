---
parent: high-level-design
prefix: LOG
---

# Logging

## Context and Design Philosophy

When a stream goes wrong, the streamer or Claude needs to see what each script did without reading
through all of Firebot's log. Every script writes its own log files, and the lines that need
attention also go to Firebot's log. A log never holds anything about a viewer.

## Where the files are

All scripts share one folder, `stream-scripts-logs`, inside the profile's `script-data` folder (the
parent of each script's own data folder, which Firebot names after the script). One file per day,
named `stream-scripts-YYYY-MM-DD.log`, with the date in UTC like Firebot's own logs. If the shared
folder cannot be made, the script uses a `logs` folder inside its own data folder instead.

Each line is `[timestamp] [LEVEL] [script] message`, where script is `countdown`, `leaderboard`,
`service`, `quiz` or `placement`. Several scripts append to the same file, so each line is written
in a single append.

## Levels

- `info`: something that happened and is worth knowing (a script started, a round began, points were awarded).
- `warn`: something went wrong that the script worked around, or a fallback was used.
- `error`: something that stopped a feature working.

Warnings and errors are also written to Firebot's logger at the same level, so they show in
Firebot's log and Logs view. Info lines go only to the files, which keeps Firebot's log quiet.

## What goes in

- Start: each script's version and the settings it uses, never a secret or an account name. The leaderboard script's settings belong to each effect that runs it and can name accounts, so it logs only its version.
- Each fallback that was silent: the live check failing, the chatters list failing or timing out, the Known Bot check failing, a settings file that could not be read.
- Every award of points, whatever its kind: the kind, the points, the place or other detail that decided them, and the reason, never a name or id. Each awarding component states this in its own specs (`LB-139`, `LBS-038`, `QZ-059`, `LBR-028`), following the rule in LOG-007.
- Quiz rounds starting and ending, with the question's difficulty and category and how it ended.
- Countdown start, replacement and finish.

## Privacy

A line never holds a viewer's name, id or message, nor an error message that could hold a file
path. Where a failure's reason helps, the line gives its kind, not Firebot's or Node's text.

## Cleaning up

When a script starts, and when the day changes, it deletes its folder's `stream-scripts-*.log`
files older than 7 days. It deletes nothing else. Logging never throws: a failure to write is
swallowed, and does not stop the script.

## Decisions & Alternatives

| Decision | Chosen | Alternatives Considered | Rationale |
|----------|--------|------------------------|-----------|
| File location | One shared folder under `script-data` | A folder per script; Firebot's own `logs` folder | One file to attach shows all scripts in time order; Firebot's own folder is its own to rotate |
| Fallback | The script's own data folder | Failing to log | Logging must never stop a script |
| Warnings and errors | Also in Firebot's log | Files only | A failure stays visible in Firebot's Logs view |
| Info lines | Files only | Also Firebot's log | Keeps Firebot's log readable |
| Retention | 7 days, same as Firebot | Longer; never | Matches Firebot's own log and keeps the folder small |
| Viewer identity | Never logged | Hashed names | Nothing about a viewer is needed to diagnose a stream |

## Open Questions & Future Decisions

### Deferred
1. Not yet run in a live Firebot.
2. No setting for the retention or for a debug level.
