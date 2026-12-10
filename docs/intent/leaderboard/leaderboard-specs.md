# Leaderboard specs

## Recording

- [x] **LB-001**: When the leaderboard script runs with Place 1, 2 or 3 from a channel reward redemption that carries a Twitch user ID, it shall append one point record holding a unique `id`, the `userId`, the display name (or the username when there is no display name) as `user`, the time as `at`, `points`, and `data` with type `placement`, the place and, when the redemption has one, the redemption ID.
- [x] **LB-002**: The leaderboard script shall award 500 points for place 1, 300 for place 2 and 100 for place 3.
- [x] **LB-003**: If the leaderboard script runs with Place 1, 2 or 3 from anything other than a channel reward redemption that carries a Twitch user ID, then it shall record no placement.
- [x] **LB-004**: If a redemption ID is already recorded, then the leaderboard script shall not record it again.
- [x] **LB-005**: If the script runs with End stream off from anything other than a Twitch event and the Place parameter is blank, missing or not 0, 1, 2 or 3, then the leaderboard script shall report an error, record nothing and return no effects.

## Storage

- [x] **LB-006**: The leaderboard script shall keep point records in the SQLite database `points.sqlite` in its Firebot script data folder, creating the folder and database when the first record is written.
- [x] **LB-007**: If `points.sqlite` exists but cannot be read as a version 1 points database, including when any record in it is malformed, then the leaderboard script shall report an error, leave the file unchanged and return no effects.
- [x] **LB-017**: When `points.sqlite` does not exist and `points.json` does, the leaderboard script shall copy every record from `points.json` into `points.sqlite` and rename the file to `points.json.imported`.
- [x] **LB-018**: If `points.json` is due for import but cannot be read in full as a version 1 record file, then the leaderboard script shall report an error, leave it unchanged, create no database and return no effects.

## Ranking

- [x] **LB-008**: The leaderboard shall score each Twitch user ID as the sum of the points on all its records, whatever their type or age.
- [x] **LB-009**: The leaderboard shall order viewers by score, then number of first-place redemptions, then second-place, then third-place, all highest first, then by name ignoring case.
- [x] **LB-010**: The leaderboard shall show at most 5 viewers, each under the display name on the record with their latest `at`.

## Display

- [x] **LB-011**: When the leaderboard script runs with a text source name, it shall return a Set OBS Source Text effect holding the line `🏆 Leaderboard` followed by one `<rank>. <name> - <score> pts` line per viewer shown.
- [x] **LB-012**: If the text source name is empty or only spaces, then the leaderboard script shall return no OBS effect.
- [x] **LB-013**: When the leaderboard script runs with Place 0, it shall return a chat message from the bot account of the form `🏆 1. <name> (<score>) | 2. <name> (<score>)`.
- [x] **LB-014**: When the leaderboard script runs with Place 1, 2 or 3 and End stream off, it shall post no chat message.
- [x] **LB-015**: While no records exist, the leaderboard script shall show exactly `No points yet`, with no heading or prefix, in OBS and in chat.
- [x] **LB-016**: The leaderboard script shall give every parameter a title.

## Support points

- [x] **LB-019**: When the leaderboard script runs from a Twitch event other than chat message, stream started or stream ended, it shall ignore the Place and End stream parameters, record any points the event earns, update the OBS text source when one is named, and post no chat message.
- [x] **LB-020**: When the Twitch sub event runs the script, new or resub, it shall award 500 points to the subscriber, with `data` of type `sub` holding the plan and whether it is a resub.
- [x] **LB-021**: When the Twitch gift sub event runs the script, it shall award 250 points to the gifter, with `data` of type `gift` and count 1.
- [x] **LB-022**: When the Twitch community subs gifted event runs the script, it shall award the gifter 250 points per sub gifted, with `data` of type `gift` holding the count.
- [x] **LB-023**: When the Twitch cheer event or one of the message effect, celebration or gigantified emote bits power-up events runs the script, it shall award 50 points for each full 100 bits, with `data` of type `bits` holding the amount.
- [x] **LB-024**: When the Twitch raid event runs the script, it shall award the raider 20 points per viewer up to 2000, with `data` of type `raid` holding the viewer count.
- [x] **LB-025**: If a Twitch event is an anonymous gift, carries no Twitch user ID, earns no points, or is not one that awards points, then the leaderboard script shall record nothing.
- [x] **LB-026**: If an event is simulated or fired manually, then the leaderboard script shall record nothing.

## Timing log

- [x] **LB-027**: When a run ends, successfully or not, the leaderboard script shall write one line to Firebot's log, except for a chat message run that succeeds without writing the database, giving the trigger type, success or failure, the total milliseconds, the milliseconds spent in the database and the number of records, with no viewer names or IDs.

## Stream sessions

- [x] **LB-028**: When the Twitch chat message event runs the script for a viewer while Twitch reports the stream live and no stream session is open, the leaderboard script shall open a stream session and count the message in it, subject to LB-029 and LB-033.
- [x] **LB-029**: If a chat message is from the streamer account, the bot account or an excluded username, carries no Twitch user ID, or its event is simulated or fired manually, then the leaderboard script shall record nothing from it.
- [x] **LB-030**: The leaderboard script shall treat a viewer as excluded when their username or display name matches an entry of the comma-separated Excluded usernames parameter, ignoring case, surrounding spaces and a leading `@`.
- [x] **LB-031**: If Twitch reports the stream offline, or the stream status cannot be read, including when it is not given within 5 seconds, and LB-051 does not apply, then the leaderboard script shall record nothing from a chat message, whether or not a stream session is open.
- [x] **LB-032**: The leaderboard script shall store stream sessions and their chatters in `points.sqlite` as each message is counted, so that an open session carries on after the stream or Firebot restarts.
- [x] **LB-033**: If a stream session the streamer ended counted a message at or after the start of the stream now live, then the leaderboard script shall open no new session and record nothing from a chat message.
- [x] **LB-034**: When a counted chat message arrives and the stream now live started more than 8 hours after the open session's last counted message, the leaderboard script shall close that session as expired, with no top chatter award, and open a new one.
- [x] **LB-035**: The leaderboard script shall add the stream session tables to an existing version 1 database without changing its `user_version` or its point records.
- [x] **LB-036**: If a chat message changes nothing, then the leaderboard script shall leave the database file unwritten and return no effects.

## Chat points

- [x] **LB-037**: When a viewer becomes the first, second or third chatter of a stream session, the leaderboard script shall award them 500, 300 or 100 points respectively, with `data` of type `first-chat` holding the place and the session ID, taking places in the order the viewers' messages arrive.
- [x] **LB-038**: When a chat message earns points, the leaderboard script shall update the OBS text source when one is named, and post no chat message.
- [x] **LB-039**: The leaderboard script shall count a viewer's message in a stream session only when it is their first in the session or arrives at least 60 seconds after their last counted one.
- [x] **LB-040**: When a stream session is ended by the streamer, the leaderboard script shall first count every chat message that arrived before the end, and none that arrived after it, and then award 1000 points to the viewer with the most counted messages in it, choosing among equals the one who reached that count first, with `data` of type `top-chatter` holding the number of counted messages and the session ID.

## Ending a stream

- [x] **LB-041**: When the Twitch stream ended event runs the script while a stream session is open, the leaderboard script shall open a Firebot text input dialog with `yes` filled in, saying that the top chatter award goes to whoever leads when it is saved and naming the current leader, and return without waiting for the answer.
- [x] **LB-042**: When that dialog is answered `yes`, ignoring case and surrounding spaces, and the session it asked about is still open, the leaderboard script shall end that session and run an OBS update, when a text source is named, and the top chatter announcement.
- [x] **LB-043**: If the dialog is cancelled or answered with anything else, then the leaderboard script shall leave the session open and award nothing.
- [x] **LB-044**: While a dialog is waiting for an answer, the leaderboard script shall open no other.
- [x] **LB-045**: If the dialog cannot be opened, then the leaderboard script shall leave the session open and report or log an error, and a later stream ended event shall be able to ask again.
- [x] **LB-046**: If the stream ended event is simulated or fired manually, then the leaderboard script shall open no dialog and change nothing; if no stream session is open, it shall open no dialog.
- [x] **LB-047**: When the script runs with End stream on from a hotkey, or from a command sent by the streamer account, the leaderboard script shall end the open stream session without asking, update the OBS text source when one is named, and post the top chatter announcement.
- [x] **LB-048**: If the script runs with End stream on from any other trigger that is not a Twitch event, then the leaderboard script shall change nothing.
- [x] **LB-049**: If the script runs with End stream on from a hotkey or the streamer's command while no stream session is open, then the leaderboard script shall change nothing and post `No stream to end` in chat.
- [x] **LB-050**: The top chatter announcement shall be a chat message from the bot account of the form `🏆 <name> chatted the most this stream and earns 1000 points!`.

## Stream start and dialog failures

- [x] **LB-051**: When a chat message arrives at or less than 5 minutes after the latest Twitch stream started event, with no stream ended event since, the leaderboard script shall treat an offline or unreadable stream status as live, with the stream starting at the time of that event.
- [x] **LB-052**: When the Twitch stream started event runs the script, the leaderboard script shall store the time in `points.sqlite` and return no effects, and if the event is simulated or fired manually it shall change nothing.
- [x] **LB-053**: If the dialog is answered `yes` and ending the session cannot be saved, then the leaderboard script shall show a Firebot error popup saying the stream was not ended and to use End stream.
- [x] **LB-054**: When the dialog is cancelled or answered with anything other than `yes`, the leaderboard script shall write a line to Firebot's log saying the stream was not ended.
