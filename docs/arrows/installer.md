# Arrow: installer

Installs and updates the released scripts in a Firebot profile on Windows.

## Status

**MAPPED** — last audited 2026-12-07 (git SHA `b93dc7d`). Tested on a Windows CI runner against temporary folders; the real download has never run.

## References

### HLD
- docs/high-level-design.md

### LLD
- docs/intent/installer/installer-design.md

### EARS
- docs/intent/installer/installer-specs.md (18 specs, `INST-*`)

### Tests
- installer/install.test.mjs

### Code
- installer/install.cmd
- installer/install.ps1

## Architecture

**Purpose:** One command that puts the latest release into Firebot and keeps it current.

**Key Components:**
1. `install.cmd` — downloads and unpacks the release, then runs the PowerShell script
2. `install.ps1` — finds the scripts folder, copies scripts, installs setup files with their questions answered, removes dropped files, records a manifest, opens Firebot on each setup file

**Depends on:** release (zip layout: `*.js`, `*.firebotsetup`, `install.ps1`, `VERSION`).

## Spec Coverage

| Category | Spec IDs | Implemented | Deferred | Gaps |
|----------|----------|-------------|----------|------|
| Core | INST-001 to INST-006 | 6 | 0 | 0 |
| Setup answers and launch | INST-007 to INST-015 | 9 | 0 | 0 |
| Startup scripts | INST-016 to INST-018 | 3 | 0 | 0 |

**Summary:** 18 of 18 specs implemented. Launching Firebot has only run against a stand-in executable; Firebot's real install path is a guess. The startup script entry shapes come from Firebot's source and have never been loaded by a running Firebot.

## Key Findings

1. **No recovery from a partial install** — `install.ps1`; a failed copy leaves a mix of versions and the old manifest (inferred).
2. **A corrupt manifest stops every later install** — `install.ps1` (inferred).

## Work Required

### Should Fix
1. Decide the behaviour for partial installs and a corrupt manifest

### Nice to Have
1. Verify the download once the repository is public
