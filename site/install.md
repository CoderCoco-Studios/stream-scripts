# Install or update (Windows)

Run this in PowerShell. The same command installs and updates:

```powershell
curl.exe -fsSL -o "$env:TEMP\install.cmd" https://github.com/CoderCoco-Studios/stream-scripts/releases/latest/download/install.cmd; if ($?) { & "$env:TEMP\install.cmd" }
```

The scripts go into the `scripts` folder of the logged-in Firebot profile. The installer
overwrites files named like the ones it ships (`countdown-start.js`, `countdown-tick.js`,
`leaderboard.js`, `leaderboard-service.js`, `leaderboard.firebotsetup`) and removes ones it shipped earlier; other files are left alone. The download
needs the repository to be public.

## Turn on custom scripts

In Firebot, turn on custom scripts in Settings > Scripts.

## Set up a script

The installer also puts `leaderboard.firebotsetup` there, answers its questions, and opens Firebot on it.
Click **Import Setup** in Firebot to create the leaderboard's events and commands; see the
[leaderboard setup](/leaderboard/#import-the-setup-recommended).

### Setup answers

The installer asks for each answer in PowerShell. Press Enter to accept the value shown, which is
your last answer or the default, or type `-` for an empty answer. It remembers them for updates.
To skip the questions, set these environment variables before running the installer:

| Variable | Answer |
|---|---|
| `STREAM_SCRIPTS_LEADERBOARD_TEXT_SOURCE` | OBS text source name (default `Leaderboard`) |
| `STREAM_SCRIPTS_LEADERBOARD_EXCLUDED_USERS` | Usernames that earn no points, comma separated |
| `STREAM_SCRIPTS_LEADERBOARD_FISHING_BOT` | Account that announces LurkBaits catches |
| `STREAM_SCRIPTS_LEADERBOARD_FIRST_REWARD` | Name of the first place channel point reward (default `First`) |
| `STREAM_SCRIPTS_LEADERBOARD_SECOND_REWARD` | Name of the second place reward (default `Second`) |
| `STREAM_SCRIPTS_LEADERBOARD_THIRD_REWARD` | Name of the third place reward (default `Third`) |

Set `STREAM_SCRIPTS_NO_PROMPT=1` to accept the shown values without asking, and
`STREAM_SCRIPTS_NO_LAUNCH=1` to skip opening Firebot.

### Tags

The leaderboard commands carry a **Leaderboard** tag. Firebot keeps tag names in its own file, so
close Firebot before running the installer and it adds the tag. If Firebot is running, the
installer says so and skips the tag; run it again with Firebot closed.

### Remove an import

In Firebot, use **File > Firebot Setups > Remove Firebot Setup** and choose the installed
`leaderboard.firebotsetup`.

- [Leaderboard setup](/leaderboard/)
- [Countdown setup](/countdown)
