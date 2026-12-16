# Install or update (Windows)

Run this in PowerShell. The same command installs and updates:

```powershell
curl.exe -fsSL -o "$env:TEMP\install.cmd" https://github.com/CoderCoco-Studios/stream-scripts/releases/latest/download/install.cmd; if ($?) { & "$env:TEMP\install.cmd" }
```

The scripts go into the `scripts` folder of the logged-in Firebot profile. The installer
overwrites files named like the ones it ships (`countdown-start.js`, `countdown-tick.js`,
`leaderboard.js`, `leaderboard-service.js`, `quiz.js`, `leaderboard.firebotsetup`) and removes ones it shipped earlier; other files are left alone. The download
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

### Startup scripts

Firebot has to start `leaderboard-service.js` and `quiz.js` itself, so on Firebot 5.67 and later the installer adds each to the
profile's plugins (a **Leaderboard Service** entry and a **Quiz** entry, with no settings). Close Firebot before running
the installer: Firebot rewrites its own files while it runs, so with Firebot open the installer
skips this step and says so; run it again with Firebot closed. It adds the entry once, leaves
everything else in `plugins.json` as it was, and does nothing if the script is already there.
Restart Firebot afterwards.

If the installer cannot read the profile's `plugins.json`, it leaves the file untouched and tells
you to add the script yourself. On Firebot 5.66 or earlier the installer does not know the
difference and reports success, but Firebot ignores the file, so add the script yourself. If you
delete the **Leaderboard Service** or **Quiz** plugin on purpose, the installer does not add it back; see
[Quiz](/quiz/#add-the-startup-script-yourself) for the quiz, or
[Standings page](/leaderboard/standings-page#add-the-startup-script-yourself).

### Check the installed version

The installer prints the release it installed, and the version Firebot reports for each script is that same release number without the `v`: `0.1.0` for release `v0.1.0`. A script you built yourself shows `0.0.0-dev`.

### Remove an import

In Firebot, use **File > Firebot Setups > Remove Firebot Setup** and choose the installed
`leaderboard.firebotsetup`.

- [Leaderboard setup](/leaderboard/)
- [Countdown setup](/countdown)
