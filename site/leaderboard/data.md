# Data and troubleshooting

## Points history

Every award is kept in `points.sqlite`, a SQLite database in the Firebot profile's
`script-data/leaderboard/` folder, named after the script's manifest name. Installing an update
leaves it alone. SQLite is built into `leaderboard.js`, so there is nothing else to install.

Awards are in the `points` table:

| Column | Holds |
|---|---|
| `id` | Unique ID of the award |
| `user_id` | Twitch user ID |
| `user` | Display name at the time |
| `at` | Time of the award, ISO 8601, UTC |
| `points` | Points awarded |
| `type` | Kind of event: `placement`, `first-chat`, `top-chatter`, `lurk`, `fishing`, `watch-streak`, `sub`, `sub-streak`, `gift`, `bits` or `raid` |
| `data` | Details of the event, as JSON; its `type` matches the `type` column |

Table `viewer_activity` holds, for each month, the user ID of everyone who chatted or redeemed
channel points.

Table `giveaways` holds every draw: the month, when it was drawn, whether support points counted
and the winners. The newest row for a month is its result.

Tables `stream_sessions` and `stream_chatters` hold each stream and how many messages counted for
each viewer, and `stream_online` the time of the last Stream Started event. A session with `outcome` `expired` was never ended, so its top chatter
was not awarded.

To correct or remove an award, close Firebot, then edit the database with a SQLite tool such as
DB Browser for SQLite, and close the tool before starting Firebot again. While Firebot runs, the
[leaderboard service](/leaderboard/standings-page) owns the file, and an edit made then is not
safe: it can be overwritten by the service's next save. If the service does notice the edit while
an award is waiting to be saved, it logs an error and stops saving: that award and every later one
are kept only in memory and lost when Firebot closes. After that notice, close Firebot and check
the file before streaming again. If the script cannot read the database, it reports an error and
leaves it untouched.

If the folder has no `points.sqlite` but has a `points.json` history, the next run copies every
record into a new database and renames the file to `points.json.imported`. If any of it cannot be
read, the script reports an error and leaves the file as it is.

## Timing log

Each run writes one line to Firebot's log, in the dated `.log` file in the `logs` folder of
Firebot's data folder (`%APPDATA%\Firebot\v5\logs\` on Windows). Search it for `Leaderboard:`:

```
Leaderboard: trigger=event success=true total=42ms database=39ms records=120
```

Chat messages and redemption events that change nothing are not logged.

`total` is the whole run, `database` the part spent opening, reading and writing the database,
and `records` the number of awards stored (`unknown` if the run failed before reading them). The
line holds no viewer names or IDs.

## Notes

- The popup, chat events and stream status check have only been tested against fakes built from
  the Firebot source.
- Effect types and fields were checked against the Firebot 5.67.0 source. The script has not
  been run in a live Firebot.
