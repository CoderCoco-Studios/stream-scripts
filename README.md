# stream-scripts
Scripts for my streams (Firebot, OBS)


## Install or update (Windows)

Run this in PowerShell. The same command installs and updates:

```powershell
curl.exe -fsSL -o "$env:TEMP\install.cmd" https://github.com/CoderCoco-Studios/stream-scripts/releases/latest/download/install.cmd; if ($?) { & "$env:TEMP\install.cmd" }
```

The scripts go into the `scripts` folder of the logged-in Firebot profile. The installer
overwrites files named like the ones it ships (`countdown-start.js`, `countdown-tick.js`) and
removes ones it shipped earlier; other files are left alone. The download needs the repository to be public.

## Cut a release

From an up-to-date `main`, push a version tag. GitHub Actions publishes the release if the tests
and the generic check pass and the tagged commit is on `main`:

```bash
git tag v0.1.0
```

```bash
git push origin v0.1.0
```
