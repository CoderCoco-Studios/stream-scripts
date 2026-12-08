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
- docs/intent/installer/installer-specs.md (5 specs, `INST-*`)

### Tests
- installer/install.test.mjs

### Code
- installer/install.cmd
- installer/install.ps1

## Architecture

**Purpose:** One command that puts the latest release into Firebot and keeps it current.

**Key Components:**
1. `install.cmd` — downloads and unpacks the release, then runs the PowerShell script
2. `install.ps1` — finds the scripts folder, copies, removes dropped files, records a manifest

**Depends on:** release (zip layout: `*.js`, `install.ps1`, `VERSION`).

## Spec Coverage

| Category | Spec IDs | Implemented | Deferred | Gaps |
|----------|----------|-------------|----------|------|
| Core | INST-001 to INST-005 | 5 | 0 | 0 |

**Summary:** 5 of 5 specs implemented.

## Key Findings

1. **No recovery from a partial install** — `install.ps1:46-60`; a failed copy leaves a mix of versions and the old manifest (inferred).
2. **A corrupt manifest stops every later install** — `install.ps1:43` (inferred).
3. **README overstates file safety** — `README.md:13-14` says added files are left alone; a file sharing a shipped name is overwritten (INST-003).

## Work Required

### Should Fix
1. Correct the README wording (INST-003)
2. Decide the behaviour for partial installs and a corrupt manifest

### Nice to Have
1. Verify the download once the repository is public
