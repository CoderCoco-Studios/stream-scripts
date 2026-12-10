# stream-scripts
Scripts for my streams (Firebot, OBS)


## Install or update (Windows)

Run this in PowerShell. The same command installs and updates:

```powershell
curl.exe -fsSL -o "$env:TEMP\install.cmd" https://github.com/CoderCoco-Studios/stream-scripts/releases/latest/download/install.cmd; if ($?) { & "$env:TEMP\install.cmd" }
```

The scripts go into the `scripts` folder of the logged-in Firebot profile. The installer
overwrites files named like the ones it ships (`countdown-start.js`, `countdown-tick.js`,
`leaderboard.js`, `leaderboard.firebotsetup`) and removes ones it shipped earlier; other files are left alone. The download
needs the repository to be public.

The installer also puts `leaderboard.firebotsetup` there. Import it in Firebot to create the
leaderboard's events and commands; see the [leaderboard setup](firebot/leaderboard/README.md#import-the-setup-recommended).

## Cut a release

In GitHub, open Actions > release > Run workflow on `main`. Or:

```bash
gh workflow run release.yml
```

`auto` picks the version from the Conventional Commit messages; `major`, `minor` and `patch`
override it. The first release is `v0.1.0`. Publishing needs the tests and the generic check to
pass.

The notes start with a Claude-written summary if the repository has a
`CLAUDE_CODE_OAUTH_TOKEN` Actions secret (create one with `claude setup-token`). Without it, or if
the summary fails, the release still publishes with the full changelog.
