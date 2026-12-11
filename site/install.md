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

The installer also puts `leaderboard.firebotsetup` there. Import it in Firebot to create the
leaderboard's events and commands; see the [leaderboard setup](/leaderboard/#import-the-setup-recommended).

- [Leaderboard setup](/leaderboard/)
- [Countdown setup](/countdown)
