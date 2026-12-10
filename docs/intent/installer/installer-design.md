---
parent: high-level-design
prefix: INST
---

# Installer

## Context and Design Philosophy

One command installs the latest release and updates it later, without disturbing other files in
the Firebot scripts folder.

## Flow

`install.cmd` downloads the release zip (or copies `STREAM_SCRIPTS_ZIP`), unpacks it to a fresh
temporary folder and runs `install.ps1`. The PowerShell script finds the logged-in profile in
`global-settings.json` (or uses `FIREBOT_SCRIPTS_DIR`), copies the shipped scripts and Firebot
setup files, removes files a previous manifest lists that are no longer shipped, and writes
`stream-scripts.manifest.json`. It prints the path of each setup file, which the user imports in
Firebot by hand.

The zip layout (`*.js`, `*.firebotsetup`, `install.ps1`, `VERSION`) is the contract with the
release component.

## Decisions & Alternatives

| Decision | Chosen | Alternatives Considered | Rationale |
|----------|--------|------------------------|-----------|
| Packaging | Batch file that downloads a zip | Self-extracting executable | [inferred] No unsigned binary to trigger SmartScreen |
| Removing old files | Only names in the previous manifest | Clearing the folder | [inferred] The folder holds other people's scripts |
| Shipped filenames | Always overwritten | Refusing on collision | [inferred] The shipped names belong to the installer |
| Where setup files go | The scripts folder | Downloads; a folder of their own | Firebot's script settings open that folder in one click, and its script list shows only `.js` files |
| Importing setup files | Left to the user | Writing Firebot's configuration files | Import asks questions, and Firebot overwrites its files while running |

## Open Questions & Future Decisions

### Deferred
1. A copy that fails midway leaves a mix of versions and the old manifest.
2. A corrupt manifest stops every later install.
3. The real download has not been exercised.
