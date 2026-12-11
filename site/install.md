# Install or update (Windows)

Run this in PowerShell. The same command installs and updates:

```powershell
curl.exe -fsSL -o "$env:TEMP\install.cmd" https://github.com/CoderCoco-Studios/stream-scripts/releases/latest/download/install.cmd; if ($?) { & "$env:TEMP\install.cmd" }
```

The scripts go into the `scripts` folder of the logged-in Firebot profile. The installer
overwrites files named like the ones it ships (`countdown-start.js`, `countdown-tick.js`,
`leaderboard.js`, `leaderboard.firebotsetup`) and removes ones it shipped earlier; other files are left alone. The download
needs the repository to be public.

## Turn on custom scripts

In Firebot, turn on custom scripts in Settings > Scripts.

## Set up a script

The installer also puts `leaderboard.firebotsetup` there, answers its questions, and opens Firebot on it.
Click **Import Setup** in Firebot to create the leaderboard's events and commands; see the
[leaderboard setup](/leaderboard/#import-the-setup-recommended).

### Setup answers

To set the answers, set these environment variables before running the installer. It remembers
them for updates:

| Variable | Answer |
|---|---|
| `STREAM_SCRIPTS_LEADERBOARD_TEXT_SOURCE` | OBS text source name (default `Leaderboard`) |
| `STREAM_SCRIPTS_LEADERBOARD_EXCLUDED_USERS` | Usernames that earn no points, comma separated |
| `STREAM_SCRIPTS_LEADERBOARD_FISHING_BOT` | Account that announces LurkBaits catches |

An empty variable does not clear a saved answer. To clear one, open `stream-scripts.settings.json`
in the profile's `scripts` folder, set its value to `""` (for example
`"leaderboard-excluded-users": ""`), and run the installer again.

Set `STREAM_SCRIPTS_NO_LAUNCH=1` to skip opening Firebot.

### Remove an import

In Firebot, use **File > Firebot Setups > Remove Firebot Setup** and choose the installed
`leaderboard.firebotsetup`.

- [Leaderboard setup](/leaderboard/)
- [Countdown setup](/countdown)
