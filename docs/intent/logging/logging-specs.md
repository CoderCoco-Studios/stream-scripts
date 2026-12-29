# Logging specs

- [x] **LOG-001**: When a script logs, it shall append a line `[timestamp] [LEVEL] [script] message` to `stream-scripts-YYYY-MM-DD.log`, dated in UTC, in `stream-scripts-logs` inside the profile's `script-data` folder.
- [x] **LOG-002**: If the shared folder cannot be made or written, then the script shall use a `logs` folder inside its own data folder.
- [x] **LOG-003**: If a line cannot be written anywhere, then the script shall carry on without logging.
- [x] **LOG-004**: When a script logs a warning or an error, it shall also pass it to Firebot's logger at the same level; info lines shall go only to the files.
- [x] **LOG-005**: When a script starts, it shall log its version and the settings it uses, leaving out secrets and anything that names an account.
- [x] **LOG-006**: When the live check, the chatters list or the Known Bot check fails, or a settings file cannot be read, the leaderboard shall log a warning that names the fallback it used.
- [x] **LOG-007**: When any script records points for a viewer, whatever the kind (placement, quiz, lurk, fishing, giveaway), it shall log the kind, the points, the place or other detail that decided them, and the reason, without the viewer's name or id.
- [x] **LOG-013**: Each component that awards points shall have its own spec naming its award kinds and the detail it logs, so that the behavior is stated in that component's section; LOG-007 is the rule they follow.
- [x] **LOG-008**: When a quiz round starts or ends, the quiz shall log the difficulty, the category and how it ended; quiz faults shall be logged as errors and everything else as info.
- [x] **LOG-009**: When a countdown starts, is replaced or finishes, the countdown scripts shall log it.
- [x] **LOG-010**: A log line shall not hold a viewer's name, id or message, nor the text of an error that can hold a file path.
- [x] **LOG-011**: When a script starts or the date changes, it shall delete its log folder's `stream-scripts-*.log` files older than 7 days and nothing else.
- [x] **LOG-012**: Where the installed documentation covers troubleshooting, it shall say where the log files and Firebot's log are and what to send.
