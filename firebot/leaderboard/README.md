# Firebot leaderboard

Awards points to viewers who redeem channel point rewards for being first, second or third to a
stream, and shows an all-time top 5 in an OBS text source and in chat. Requires Firebot v5; the
on-screen leaderboard also needs its OBS integration connected.

| Place | Points |
|---|---|
| 1 | 500 |
| 2 | 300 |
| 3 | 100 |

## Build

```bash
npm install
```

```bash
npm run build
```

The output is `dist/leaderboard.js`.

## Firebot setup

1. Turn on custom scripts in Settings > Scripts.
2. Copy the built file into the scripts folder.
3. In OBS, create a text source for the leaderboard (e.g. `Leaderboard`).
4. Create three channel point rewards, for first, second and third. In each reward's Twitch
   settings, limit it to one redemption per stream; the script records every redemption Firebot
   sends it.
5. Give each reward one **Run Custom Script** effect. Pick `leaderboard.js`, set **Place** to `1`,
   `2` or `3` to match the reward, and set **Text source name** to the exact OBS text source name.
6. Create a `!leaderboard` command with the same effect and **Place** `0`. It posts the
   leaderboard in chat from the bot account and refreshes the OBS source. Leave **Text source
   name** empty to leave OBS alone.

## Points history

Every award is kept in `points.sqlite`, a SQLite database in the Firebot profile's
`script-data/leaderboard/` folder, named after the script's manifest name. Installing an update
leaves it alone. SQLite is built into `leaderboard.js`, so there is nothing else to install.

The database has one table, `points`:

| Column | Holds |
|---|---|
| `id` | Unique ID of the award |
| `user_id` | Twitch user ID |
| `user` | Display name at the time |
| `at` | Time of the award, ISO 8601, UTC |
| `points` | Points awarded |
| `type` | Kind of event, e.g. `placement` |
| `data` | Details of the event, as JSON; its `type` matches the `type` column |

To correct or remove an award, edit the database with a SQLite tool such as DB Browser for
SQLite, between redemptions. If the script cannot read the database, it reports an error and
leaves it untouched.

If the folder has no `points.sqlite` but has a `points.json` history, the next run copies every
record into a new database and renames the file to `points.json.imported`. If any of it cannot be
read, the script reports an error and leaves the file as it is.

## Notes

- Only real channel reward redemptions are recorded. Test runs and manual triggers in Firebot
  just refresh the display.
- Re-running a redemption from Firebot's activity feed does not award it twice.
- Refunding a redemption in Twitch does not remove its points.
- Effect types and fields were checked against the Firebot 5.67.0 source. The script has not
  been run in a live Firebot.
