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
setup files, removes files a previous manifest lists that are no longer shipped, fills the setup
files' answers, writes `stream-scripts.manifest.json`, and starts Firebot on each setup file.

The zip layout (`*.js`, `*.firebotsetup`, `install.ps1`, `VERSION`) is the contract with the
release component.

### Setup answers

A shipped setup file keeps its import questions, so it can still be imported on its own and
Firebot asks them. The installer answers them instead: for each question it replaces the
question's `replaceToken` in the copy it writes to the scripts folder and drops the questions, so
Firebot's import dialog has nothing to fill in. The zip is never modified. A question's answer is
the first of:

1. the environment variable `STREAM_SCRIPTS_` plus the question's id in upper case with `-`
   changed to `_` (id `leaderboard-text-source` reads `STREAM_SCRIPTS_LEADERBOARD_TEXT_SOURCE`);
2. the user's reply to a prompt in the installer's console. The prompt shows the question, its
   help text and a suggestion: the value saved under that id in `stream-scripts.settings.json` in
   the scripts folder by an earlier install, else the question's own default answer, else empty.
   Enter accepts the suggestion and `-` answers with an empty value. When there is no console to
   read, or `STREAM_SCRIPTS_NO_PROMPT` is set, the suggestion is the answer.

An environment variable skips its prompt, so an unattended run sets them all.

After a successful install the answers used are saved to that settings file, so an update offers
them again. The settings file records the user's choices, not the release's contents: it is never
listed in the manifest and never removed. A setup file without questions is copied as it is.

### Tags

A setup can name a tag on its components but cannot create it: tag definitions live in the
profile's `sort-tags.json`, a map from tag list (`commands`, `events`, ...) to `{ id, name }`
entries that Firebot reads at startup and rewrites when it saves. A shipped setup lists the
definitions it needs under a top-level `streamScriptsSortTags` key, which Firebot ignores. The
installer adds any whose id is missing, leaves everything else in the file as it was, and writes
the installed setup without the key. It only does this while Firebot is closed, and it never
rewrites a file it could not parse; either way it carries on and says how to add the tags.

### Startup scripts

A startup script runs when Firebot launches. From Firebot 5.67 these are plugins, and Firebot
records them in `plugins.json` in the profile folder, not in the scripts folder: a JSON object
keyed by an entry id, each entry holding `id`, `fileName`, `enabled`, `legacyImport` and
`parameters`. The installer targets Firebot 5.67 and later. It does not check Firebot's version, so
on an earlier Firebot it writes a file that Firebot ignores and the script is added by hand.

The release names the scripts that need it (today `leaderboard-service.js` and `quiz.js`, scripts that take
no parameters), and the installer registers each one that the release ships, with a fixed id for
each script. An entry is only added when the file does not already name the script, which makes a
repeat run change nothing and respects a script the streamer added by hand.

A script the installer registered once is not registered again: a plugin entry that is missing
later was removed on purpose. The installer keeps its own record of what it registered,
`stream-scripts.startup.json` in the scripts folder, a JSON list of script names. Like the settings
file it is never listed in the manifest and never removed, and a name is added only after the
entry was written, so a registration that was skipped or failed is tried again. A profile that
Firebot migrated from 5.66 has no such record, but Firebot 5.67 leaves the older
`startup-scripts-config.json` in place and deleting a plugin does not delete the older entry, so
the installer also reads that file, never writes it, and treats an entry there that names the
script the same way. An older file or record that cannot be read is ignored.

The new entry is spliced into the file's own text, so every other entry, and the file's
formatting, stay as they were. A file that does not exist is created, since Firebot creates it
only once a plugin is saved. The file is written to a temporary name and moved into place, so it
is never left half written. Firebot keeps its configuration in memory and rewrites it, so the
installer only registers a script while Firebot is closed. When Firebot is running or the file
cannot be read as a JSON object, the installer leaves it unchanged, says why, and tells the
streamer to add the script by hand and run the installer again. The rest of the install still
succeeds.

### Launching Firebot

Firebot opens its import dialog for a `.firebotsetup` passed on its command line, or to a second
launch while it is already running. The dialog has no questions to answer, so the user's only
step is its **Import Setup** button. The installer starts Firebot (path from `FIREBOT_EXE`, else
the standard per-user install location) once per setup file, after the files are in place. The
installer always prints each setup file's path too, because a Firebot that is still starting can
miss the path it was given. When Firebot cannot be found or started, or `STREAM_SCRIPTS_NO_LAUNCH`
is set, it prints the path alone and still succeeds.

Removing what an import created is Firebot's own **File > Firebot Setups > Remove Firebot Setup**
with the same installed file, which is why the installer leaves the setup file in the scripts
folder.

## Decisions & Alternatives

| Decision | Chosen | Alternatives Considered | Rationale |
|----------|--------|------------------------|-----------|
| Packaging | Batch file that downloads a zip | Self-extracting executable | [inferred] No unsigned binary to trigger SmartScreen |
| Removing old files | Only names in the previous manifest | Clearing the folder | [inferred] The folder holds other people's scripts |
| Shipped filenames | Always overwritten | Refusing on collision | [inferred] The shipped names belong to the installer |
| Where setup files go | The scripts folder | Downloads; a folder of their own | Firebot's script settings open that folder in one click, and its script list shows only `.js` files |
| Importing setup files | Start Firebot on the file; the user clicks Import | Writing Firebot's configuration files; a startup script calling Firebot's private import handler | Firebot has no unattended import. Its files are overwritten while it runs and their schema is internal; the private handler is untested and can break on any update |
| Setup questions | The installer answers the file's questions from env vars, saved settings, then the question's default, and installs a copy without them | Questions asked in the dialog; a second, question-free file shipped beside the first | One command with nothing to type, answers survive updates, and the file stays importable by hand with its questions |
| Asking | In the installer's console, suggesting the saved or default value | In Firebot's import dialog, which saves nothing | The installer already owns the answers; asking there lets an update offer the last ones, and the import stays a single click |
| Tag definitions | The installer merges them into `sort-tags.json` while Firebot is closed | Asking the user to create the tags; editing the file while Firebot runs | A setup cannot define tags. Firebot rewrites its files while it runs, which would drop the edit |
| Registering startup scripts | The installer adds the entry to the profile's `plugins.json` while Firebot is closed | Telling the streamer to add each script by hand in Firebot's settings; a setup file that creates it | Firebot's setup import does not create startup scripts, and the by-hand steps are easy to skip, leaving the service not running without a sign of it |
| Removed on purpose | A script the installer recorded in `stream-scripts.startup.json`, or that the older `startup-scripts-config.json` names, is never added again | Adding it whenever `plugins.json` lacks it; relying on the older file alone | Firebot deletes no trace when a plugin is removed, so the installer keeps its own, and the older file covers profiles migrated before it existed; a fresh 5.67 profile has only the record |
| Firebot versions | 5.67 and later only | Also writing `startup-scripts-config.json`, which Firebot 5.66 and earlier read, with a restore when one of two writes fails | The streamer runs 5.67, which moves plugin-era scripts into `plugins.json`; supporting the older file doubled the files to keep consistent for a version nobody here runs |
| Editing the file | Splice the entry into the existing text | Parse and rewrite the whole file | A rewrite can change numbers, escapes and layout of entries the installer does not own |
| Missing file | Create it | Treat it as an error and ask for the by-hand steps | A profile with no startup scripts has no file, and treating that as an error would leave the common case unregistered |
| Where answers persist | `stream-scripts.settings.json` beside the scripts | Environment only; Firebot's configuration | Survives updates without touching Firebot's files |

## Open Questions & Future Decisions

### Deferred
1. A copy that fails midway leaves a mix of versions and the old manifest.
2. A corrupt manifest stops every later install.
3. The real download has not been exercised.
