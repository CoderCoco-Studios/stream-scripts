# Installer specs

- [x] **INST-001**: When run, the installer shall copy the release's scripts and Firebot setup files into the logged-in Firebot profile's scripts folder.
- [x] **INST-002**: When updating, the installer shall remove files it previously installed that the release no longer ships.
- [x] **INST-003**: The installer owns the filenames the release ships and shall overwrite them; it shall leave all other files it did not install untouched.
- [x] **INST-004**: When installation succeeds, the installer shall record the installed files and print the version.
- [x] **INST-005**: If Firebot or the release cannot be found, then the installer shall exit with an error message.
- [x] **INST-006**: When installation succeeds, the installer shall print the path of each Firebot setup file it installed.
