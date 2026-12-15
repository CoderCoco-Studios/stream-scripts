# Installer specs

- [x] **INST-001**: When run, the installer shall copy the release's scripts and Firebot setup files into the logged-in Firebot profile's scripts folder.
- [x] **INST-002**: When updating, the installer shall remove files it previously installed that the release no longer ships.
- [x] **INST-003**: The installer owns the filenames the release ships and shall overwrite them; it shall leave all other files it did not install untouched.
- [x] **INST-004**: When installation succeeds, the installer shall record the installed files and print the version.
- [x] **INST-005**: If Firebot or the release cannot be found, then the installer shall exit with an error message.
- [x] **INST-006**: When installation succeeds, the installer shall print the path of each Firebot setup file it installed, whether or not it launched Firebot.
- [x] **INST-007**: When copying a Firebot setup file that has import questions, the installer shall replace each question's token in the installed copy with its answer, escaped for a JSON string, remove the questions from that copy, and leave the release's own file unchanged.
- [x] **INST-008**: The installer shall take each answer from the environment variable `STREAM_SCRIPTS_` plus the question id in upper case with `-` changed to `_`, else from the user's reply to a prompt for that question.
- [x] **INST-009**: When installation succeeds, the installer shall save the answers it used to `stream-scripts.settings.json` in the scripts folder, and shall not list that file in the manifest or remove it.
- [x] **INST-010**: When installation succeeds, the installer shall start Firebot with each installed setup file as its argument, unless `STREAM_SCRIPTS_NO_LAUNCH` is set.
- [x] **INST-011**: If Firebot cannot be found or started, then the installer shall still succeed and print the path of each setup file to import by hand.
- [x] **INST-012**: When a question has no environment variable, the installer shall ask it in its console, showing the question and its help text and suggesting the saved answer, else the question's default answer, else empty; Enter shall accept the suggestion and `-` shall give an empty answer.
- [x] **INST-013**: If `STREAM_SCRIPTS_NO_PROMPT` is set or the console cannot be read, then the installer shall use the suggested answer without asking.
- [x] **INST-014**: When a setup file lists tag definitions under `streamScriptsSortTags`, the installer shall add each to the profile's `sort-tags.json` under its tag list unless a tag with that id is already there, keep every other tag, and remove the key from the installed copy.
- [x] **INST-015**: If Firebot is running or `sort-tags.json` cannot be read as JSON, then the installer shall leave that file unchanged, say why and how to add the tags, and still succeed.
- [x] **INST-016**: When the release ships a script that must run at Firebot startup (`leaderboard-service.js`), the installer shall add an entry for it, with no parameters and a fixed id, to `plugins.json` in the profile folder, unless that file or the profile's `startup-scripts-config.json` already has an entry for that script. The installer shall not write `startup-scripts-config.json`.
- [x] **INST-017**: When adding a startup script entry, the installer shall leave all other content of the file unchanged, and shall create the file if it does not exist.
- [x] **INST-018**: If Firebot is running or `plugins.json` cannot be read as a JSON object, then the installer shall leave the file unchanged, say why and how to add the script in Firebot by hand, and still succeed.
