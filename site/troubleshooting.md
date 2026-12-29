# Troubleshooting and log files

When something goes strange on stream, look at the log files first. They say what each script did, and where it fell back to something else.

## The scripts' own log files

All the scripts write to one folder, `stream-scripts-logs`, inside your Firebot profile's `script-data` folder:

```text
%APPDATA%\Firebot\v5\profiles\<your profile>\script-data\stream-scripts-logs
```

There is one file a day, named `stream-scripts-YYYY-MM-DD.log`, with the date in UTC. Files older than 7 days are deleted. Each line starts with the time and says which script wrote it: `countdown`, `leaderboard`, `service`, `quiz` or `placement`.

If that folder cannot be made, each script writes to a `logs` folder inside its own folder in `script-data` instead.

The files record when each script started (with its version), every award of points (the kind, the points and the place or other detail), quiz rounds starting and ending, countdowns starting, being replaced and finishing, and each time a script had to fall back to a default. They never hold a viewer's name or ID.

## Firebot's own log

Warnings and errors from the scripts are also in Firebot's log, tagged with the name of the script Firebot ran (`[Plugin: ...]`):

```text
%APPDATA%\Firebot\v5\logs\YYYY-MM-DD.log
```

Firebot keeps 7 days of these as well. Its Logs view shows the same lines. You do not need to turn on debug mode.

## Sending a log to get help

Attach the day's `stream-scripts-YYYY-MM-DD.log` where you are asking for help. Firebot's own log can hold other things, such as your Windows user name in file paths and lines from other scripts, so read it before sharing it and send only the part around the problem.
