# Installer specification

| ID | Requirement |
|---|---|
| INST-001 | When run, the installer shall copy the release's scripts into the logged-in Firebot profile's scripts folder. |
| INST-002 | When updating, the installer shall remove scripts it previously installed that the release no longer ships. |
| INST-003 | The installer owns the filenames the release ships and shall overwrite them; it shall leave all other files it did not install untouched. |
| INST-004 | When installation succeeds, the installer shall record the installed files and print the version. |
| INST-005 | If Firebot or the release cannot be found, then the installer shall exit with an error message. |
