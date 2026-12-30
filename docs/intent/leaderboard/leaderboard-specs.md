# Leaderboard specs

## Recording

- [x] **LB-001**: When the leaderboard script runs with Place 1, 2 or 3 from a channel reward redemption that carries a Twitch user ID, other than a redemption event run for an account LB-121 gives no placement, it shall append one point record holding a unique `id`, the `userId`, the display name (or the username when there is no display name) as `user`, the time as `at`, `points`, and `data` with type `placement`, the place worked out as [LBR-016](../placement-rewards/placement-rewards-specs.md) says and, when the redemption has one, the redemption ID. The Place parameter only says that the run is a placement; its value 1, 2 or 3 does not choose the place.
- [x] **LB-002**: The leaderboard script shall award 500 points for place 1, 300 for place 2, 100 for place 3 and 50 for each later place.
- [x] **LB-003**: If the leaderboard script runs with Place 1, 2 or 3 from anything other than a channel reward redemption that carries a Twitch user ID, then it shall record no placement.
- [x] **LB-004**: If a redemption ID is already recorded, then the leaderboard script shall not record it again.
- [x] **LB-005**: If the script runs with End stream off, Giveaway off and Lurk points off from anything other than a Twitch event and the Place parameter is blank, missing or not 0, 1, 2 or 3, then the leaderboard script shall report an error, record nothing and return no effects.

## Storage

- [x] **LB-006**: While the leaderboard script opens the file itself (LB-125), it shall keep point records in the SQLite database `points.sqlite` in its Firebot script data folder, creating the folder and database when the first record is written.
- [x] **LB-007**: If `points.sqlite` exists but cannot be read as a version 1 points database, including when any record in it is malformed, then the leaderboard script shall report an error, leave the file unchanged and return no effects.
- [x] **LB-017**: When `points.sqlite` does not exist and `points.json` does, the leaderboard script shall copy every record from `points.json` into `points.sqlite` and rename the file to `points.json.imported`.
- [x] **LB-018**: If `points.json` is due for import but cannot be read in full as a version 1 record file, then the leaderboard script shall report an error, leave it unchanged, create no database and return no effects.
- [x] **LB-111**: While the leaderboard script opens the file itself (LB-125) and `points.sqlite` holds what the leaderboard script last checked or wrote, the leaderboard script shall award points and show the leaderboard without reading every record again; only the giveaway reads them all.
- [x] **LB-124**: While the leaderboard service object (LBS-002) is on `globalThis` with `contract` 1 and a `dataDir` equal to the script's `scriptDataDir`, the leaderboard script shall make every read and write of the history through that object's `read` and `update`, and shall not open `points.sqlite` itself.
- [x] **LB-125**: If the leaderboard service object is absent, or its `dataDir` is not the script's `scriptDataDir`, or its `contract` is not 1, then the leaderboard script shall open `points.sqlite` itself, and for a `contract` other than 1 shall log once until Firebot restarts that it is ignoring the service.

## Ranking

- [x] **LB-008**: The all-time leaderboard shall score each Twitch user ID as the sum of the points on all its records, whatever their type or age.
- [x] **LB-009**: The leaderboard shall order viewers by score, then number of first-place redemptions, then second-place, then third-place, all highest first, then by name ignoring case.
- [x] **LB-010**: The leaderboard shall show at most 5 viewers, each under the display name on the record with their latest `at`.

## Display

- [x] **LB-011**: When the leaderboard script shows the all-time leaderboard with a text source name, it shall return a Set OBS Source Text effect holding the line `🏆 Leaderboard` followed by one `<rank>. <name> - <score> pts` line per viewer shown.
- [x] **LB-012**: If the text source name is empty or only spaces, then the leaderboard script shall return no OBS effect.
- [x] **LB-013**: When the leaderboard script runs with Place 0, Giveaway off, End stream off, Lurk points off and the all-time period, it shall return a chat message from the bot account of the form `🏆 1. <name> (<score>) | 2. <name> (<score>)`.
- [x] **LB-014**: When the leaderboard script runs with Place 1, 2 or 3, End stream off, Giveaway off and Lurk points off, it shall post a chat message only when it records a placement, and that message is the one [LBR-017](../placement-rewards/placement-rewards-specs.md) describes.
- [x] **LB-015**: While no records exist, the all-time leaderboard shall show exactly `No points yet`, with no heading or prefix, in OBS and in chat.
- [x] **LB-016**: The leaderboard script shall give every parameter a title.

## Support points

- [x] **LB-019**: When the leaderboard script runs from a Twitch event other than chat message, stream started, stream ended, outgoing raid complete or a channel point redemption with Place 1, 2 or 3 (LB-121), it shall ignore the Place, End stream, Giveaway and Lurk points parameters, record any points the event earns, update the OBS text source when one is named, and post no chat message.
- [x] **LB-020**: When the Twitch sub event runs the script, new or resub, it shall award 500 points to the subscriber, with `data` of type `sub` holding the plan and whether it is a resub.
- [x] **LB-021**: When the Twitch gift sub event runs the script, it shall award 250 points to the gifter, with `data` of type `gift` and count 1.
- [x] **LB-022**: When the Twitch community subs gifted event runs the script, it shall award the gifter 250 points per sub gifted, with `data` of type `gift` holding the count.
- [x] **LB-023**: When the Twitch cheer event or one of the message effect, celebration or gigantified emote bits power-up events runs the script, it shall award 50 points for each full 100 bits, with `data` of type `bits` holding the amount.
- [x] **LB-024**: When the Twitch raid event runs the script, it shall award the raider 20 points per viewer up to 2000, with `data` of type `raid` holding the viewer count.
- [x] **LB-025**: If a Twitch event is an anonymous gift, carries no Twitch user ID, earns no points, or is not one that awards points, then the leaderboard script shall record nothing.
- [x] **LB-026**: If an event is simulated or fired manually, then the leaderboard script shall record nothing.

## Timing log

- [x] **LB-027**: When a run ends, successfully or not, the leaderboard script shall write one line to Firebot's log, except for a chat message or channel point redemption event run that succeeds without writing the database, giving the trigger type, success or failure, the total milliseconds, the milliseconds spent in the database and the number of records, with no viewer names or IDs.

## Stream sessions

- [x] **LB-028**: When the Twitch chat message event runs the script for a viewer while Twitch reports the stream live and no stream session is open, the leaderboard script shall open a stream session and count the message in it, subject to LB-029 and LB-033.
- [x] **LB-029**: If a chat message is from the streamer account, the bot account or an excluded username, carries no Twitch user ID, or its event is simulated or fired manually, then the leaderboard script shall record nothing from it.
- [x] **LB-030**: The leaderboard script shall treat a viewer as excluded when their username or display name matches an entry of the comma-separated Excluded usernames parameter, ignoring case, surrounding spaces and a leading `@`.
- [x] **LB-031**: If Twitch reports the stream offline, or the stream status cannot be read, including when it is not given within 5 seconds, and LB-051 does not apply, then the leaderboard script shall count nothing from a chat message and award nothing for it, whether or not a stream session is open, recording only the activity of LB-113.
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

- [x] **LB-041**: When the Twitch stream ended event runs the script while a stream session is open, the leaderboard script shall open a Firebot input dialog of input type `hidden` with the value `yes` and a confirm button labelled `Yes, end stream`, saying that the top chatter award goes to whoever leads when the stream is ended and naming the current leader, and return without waiting for the answer.
- [x] **LB-042**: When that dialog is answered `yes`, ignoring case and surrounding spaces, and the session it asked about is still open, the leaderboard script shall end that session and run an OBS update, when a text source is named, and the top chatter announcement.
- [x] **LB-043**: If the dialog is cancelled or answered with anything else, then the leaderboard script shall leave the session open and award nothing.
- [x] **LB-044**: While a dialog is waiting for an answer, the leaderboard script shall open no other.
- [x] **LB-045**: If the dialog cannot be opened, then the leaderboard script shall leave the session open and report or log an error, and a later stream ended event shall be able to ask again.
- [x] **LB-046**: If the stream ended event is simulated or fired manually, then the leaderboard script shall open no dialog and change nothing; if no stream session is open, it shall open no dialog.
- [x] **LB-047**: When the script runs with End stream on from a hotkey, or from a command sent by the streamer account, the leaderboard script shall end the open stream session without asking, update the OBS text source when one is named, and post the top chatter announcement.
- [x] **LB-048**: If the script runs with End stream on from any other trigger that is not a Twitch event, then the leaderboard script shall change nothing.
- [x] **LB-049**: If the script runs with End stream on from a hotkey or the streamer's command while no stream session is open, then the leaderboard script shall change nothing and post `No stream to end` in chat.
- [x] **LB-122**: When the Twitch outgoing raid complete event runs the script while a stream session is open, the leaderboard script shall end that session without opening a dialog, update the OBS text source when one is named, and post the top chatter announcement.
- [x] **LB-123**: If the Twitch outgoing raid complete event is simulated or fired manually, or runs the script while no stream session is open, then the leaderboard script shall change nothing and post no chat message.
- [x] **LB-050**: The top chatter announcement shall be a chat message from the bot account of the form `🏆 <name> chatted the most this stream and earns 1000 points!`.

## Stream start and dialog failures

- [x] **LB-051**: When a chat message arrives at or less than 5 minutes after the latest Twitch stream started event, with no stream ended event since, the leaderboard script shall treat an offline or unreadable stream status as live, with the stream starting at the time of that event.
- [x] **LB-052**: When the Twitch stream started event runs the script, the leaderboard script shall store the time in `points.sqlite` and return no effects, and if the event is simulated or fired manually it shall change nothing.
- [x] **LB-053**: If the dialog is answered `yes` and, while the leaderboard script opens the file itself (LB-125), ending the session cannot be saved, then the leaderboard script shall show a Firebot error popup saying the stream was not ended and to use End stream.
- [x] **LB-054**: When the dialog is cancelled or answered with anything other than `yes`, the leaderboard script shall write a line to Firebot's log saying the stream was not ended.

## Monthly leaderboard

- [x] **LB-055**: Where the Leaderboard period parameter is `month`, the leaderboard script shall rank, in OBS and in chat, only the records whose `at` falls in the current calendar month in the machine's local time, scored, ordered and limited as in LB-008, LB-009 and LB-010.
- [x] **LB-056**: If the Leaderboard period parameter is missing or is anything other than `month`, then the leaderboard script shall show the all-time leaderboard.
- [x] **LB-057**: Where the Leaderboard period is `month`, the OBS text shall be headed `🏆 <month name> Leaderboard`, and the chat message shall have the form `🏆 <month name>: 1. <name> (<score>) | 2. <name> (<score>)`.
- [x] **LB-058**: Where the Leaderboard period is `month`, while the current month has no records, the leaderboard script shall show exactly `No points yet in <month name>` in OBS and in chat.

## Giveaway

- [x] **LB-059**: When the script runs with Giveaway `current` or `previous` and End stream off from a hotkey, or from a command sent by the streamer account, and no result is saved for that month, the leaderboard script shall draw the winners, save the result and post it in chat from the bot account, recording no points and returning no OBS effect.
- [x] **LB-060**: The giveaway shall cover the current calendar month for Giveaway `current` and the one before it for `previous`, both in the machine's local time.
- [x] **LB-061**: While Support points count for giveaway is off or missing, the giveaway shall score each viewer from only their records of that month with type `placement`, `first-chat`, `top-chatter`, `lurk`, `watch-streak`, `fishing` or `quiz`.
- [x] **LB-062**: While Support points count for giveaway is on, the giveaway shall score each viewer from all their records of that month.
- [x] **LB-063**: The giveaway shall pick no viewer whose giveaway score is zero or less, nor one not active in its month as in LB-112, nor the streamer account, the bot account, a viewer with a username or display name in Excluded usernames on any of their records, or a viewer whose Twitch user ID Twitch gives for an excluded username or the fishing bot account.
- [x] **LB-064**: If a draw or practice run needs the user IDs of excluded usernames or the fishing bot account and Twitch cannot be asked, fails or returns none of them, then the leaderboard script shall save nothing and post `The giveaway draw did not happen: Twitch could not look up the excluded usernames or the fishing bot account. Check their spelling and try again.` from the bot account, after the practice prefix of LB-073 on a practice run.
- [x] **LB-077**: If Twitch has not answered the lookup of excluded usernames within 3 seconds, then the leaderboard script shall treat the lookup as failed.
- [x] **LB-065**: The giveaway shall award its top places to the first three eligible viewers in the order of LB-009, applied to giveaway scores.
- [x] **LB-066**: When more than three viewers are eligible, the giveaway shall pick one more, with `crypto.randomInt`, from all eligible viewers outside the top three, each with equal chance.
- [x] **LB-067**: The giveaway announcement shall have the form `🎉 <month name> <year> giveaway winners! 1st <name> (<score> pts) | 2nd <name> (<score> pts) | 3rd <name> (<score> pts) | Random draw: <name>`, leaving out any place with no winner.
- [x] **LB-068**: The leaderboard script shall save giveaway results in `points.sqlite` without changing its `user_version` or its point records.
- [x] **LB-069**: When a real giveaway run finds a result saved for its month and is not a redraw, the leaderboard script shall post the latest saved winners, with `(drawn <day> <month name> <year>)` after the words `giveaway winners`, and leave the database unchanged.
- [x] **LB-070**: When the streamer's command has `redraw`, ignoring case, as its first argument and Giveaway is set, the leaderboard script shall draw again and save the new result, keeping the earlier ones.
- [x] **LB-071**: If no viewer is eligible, then the giveaway shall post `No one is eligible for the <month name> <year> giveaway: winners need points and a chat message or channel point redemption that month` and save nothing.
- [x] **LB-072**: If, while the leaderboard script opens the file itself (LB-125), a drawn result cannot be saved, then the leaderboard script shall report an error and post no winners.
- [x] **LB-073**: When the script runs with Giveaway set from a manual trigger, the leaderboard script shall save no result, draw no random winner, and post `🧪 Practice only, nothing saved. <month name> <year> giveaway: ` followed by the top places as in LB-067 and, when a random draw would be held, `| Random draw: 1 of <count> other viewers`.
- [x] **LB-074**: If the script runs with Giveaway set from a trigger that is not a hotkey, the streamer account's command, a manual trigger or a Twitch event, then the leaderboard script shall change nothing and return no effects.
- [x] **LB-075**: If the script runs from anything other than a Twitch event with both End stream on and Giveaway set, then the leaderboard script shall report an error, change nothing and return no effects.
- [x] **LB-076**: If the script runs from anything other than a Twitch event with a Giveaway value other than blank, `off`, `current` or `previous`, then the leaderboard script shall report an error, change nothing and return no effects.

## Giveaway activity

- [x] **LB-112**: The giveaway shall take a viewer as active in a month when the database holds an activity row of theirs for that month, a `placement` or `first-chat` record of theirs in it, or a stream session message of theirs last counted in it.
- [x] **LB-113**: When the Twitch chat message event runs the script for a viewer, the leaderboard script shall record them as active in the month the message arrived, whatever the message says, whether or not the stream is live and whether or not it earns points.
- [x] **LB-114**: When a Twitch channel point redemption event of LB-078 runs the script for a viewer, the leaderboard script shall record them as active in the month it arrived, award nothing and return no effects, unless the event carries Place 1, 2 or 3 as in LB-121.
- [x] **LB-115**: If a viewer is already recorded as active in the month, then the leaderboard script shall write nothing for their activity.
- [x] **LB-116**: The leaderboard script shall record no activity for the streamer account, the bot account, the fishing bot account, an excluded username as in LB-030, a viewer with no Twitch user ID, or a simulated or manually fired event.
- [x] **LB-117**: When the giveaway is drawn or practised, the leaderboard script shall first save everything from the chat messages that have already arrived, including those still waiting for the stream status.

## Firebot setup file

- [x] **LB-078**: The Firebot setup file `leaderboard.firebotsetup` shall hold, in one active event set named `Leaderboard` and none on the main events list, exactly one active event with no filter and Place 0 for each of the Twitch events chat message, stream started, stream ended, outgoing raid complete, sub, gift sub, community subs gifted, cheer, message effect power-up, celebration power-up, gigantified emote power-up, raid, watch streak, custom reward redemption, and the redemptions of Twitch's rewards for a message in sub-only mode, a highlighted message, a random emote unlock, a chosen emote unlock and a modified emote unlock. The event of LB-084 is a second, unfiltered redemption event with Place 1 and is not counted here.
- [x] **LB-079**: The setup file shall hold an active command `!leaderboard` that runs the script with Place 0, the all-time period and the OBS text source.
- [x] **LB-080**: The setup file shall hold an active command `!monthly` that runs the script with Place 0, the `month` period and no text source name.
- [x] **LB-081**: The setup file shall hold an active command `!endstream` that runs the script with End stream on and the OBS text source.
- [x] **LB-082**: The setup file shall hold an active command `!giveaway` that runs the script with Giveaway `previous` and Support points count for giveaway off.
- [x] **LB-083**: The setup file shall restrict `!endstream` and `!giveaway` to the Twitch Streamer role, with no restriction failure message.
- [x] **LB-084**: The setup file shall hold, in the event set, one active Twitch channel point redemption event, with no reward name filter, that runs the script with Place 1 and lets the script choose the reward (LB-140) and the OBS text source, and shall hold no preset effect lists.
- [x] **LB-085**: Every effect in the setup file shall be a Run Custom Script effect for `leaderboard.js` whose parameters are exactly those the script defines, with End stream and Giveaway off except on the commands of LB-081 and LB-082, and Lurk points off except on the timer of LB-101.
- [x] **LB-086**: Every effect in the setup file that names the OBS text source shall use the all-time period.
- [x] **LB-087**: When the setup file is imported, it shall ask for the OBS text source name, filled in with `Leaderboard`, and put the answer in every event except stream started and the channel point redemption events that name no reward, in the lurk points timer, in `!leaderboard`, in `!endstream` and in the `First?` reward event.
- [x] **LB-088**: When the setup file is imported, it shall ask for excluded usernames and put the answer in the chat message event, the channel point redemption events, the lurk points timer and `!giveaway`.
- [x] **LB-089**: Where the excluded usernames question is left empty, the setup file shall import with no excluded usernames.
- [x] **LB-090**: Every command, event, event set and timer in the setup file shall have a unique ID that stays the same from one release to the next.
- [x] **LB-101**: The setup file shall hold one active timer that runs the script with Lurk points on and the OBS text source, every 60 seconds, only while the stream is live, with no required chat lines.

## Streaks

- [x] **LB-099**: When the Twitch watch streak event runs the script, it shall award the viewer 100 points per stream in the streak, up to 1000, with `data` of type `watch-streak` holding the streak count.
- [x] **LB-100**: When the Twitch sub event runs the script for a resub that carries a streak of one month or more, it shall award, besides the points of LB-020, 100 points per month of the streak up to 1000, as a second record with `data` of type `sub-streak` holding the months, saving both records together; a sub that is not a resub, or carries no streak, shall earn no streak bonus.

## Lurk points

- [x] **LB-091**: When the script runs with Lurk points on from a timer or a scheduled effect list while Twitch reports the stream live, the leaderboard script shall, for each viewer Twitch lists in chat who was last seen between 30 seconds and 2 minutes ago, award `round(5 × seconds since last seen ÷ 60)` points, once per Twitch user ID, with `data` of type `lurk`, set that viewer's last-seen time to now, and save all the records and last-seen times together.
- [x] **LB-092**: The leaderboard script shall award no lurk points to the streamer account, the bot account, an excluded username as in LB-030, or a chatter with no Twitch user ID.
- [x] **LB-093**: If a viewer was last seen less than 30 seconds ago, then the leaderboard script shall award that viewer no lurk points and leave their last-seen time unchanged, including after Firebot restarts.
- [x] **LB-094**: If Twitch reports the stream offline, or the stream status cannot be read, including when it is not given within 5 seconds, then the leaderboard script shall award no lurk points.
- [x] **LB-095**: If the chatter list cannot be read, is not given within 5 seconds, or holds nobody who can be awarded, then the leaderboard script shall write nothing, leaving every last-seen time as it was.
- [x] **LB-096**: If the script runs with Lurk points on from a trigger that is not a timer, a scheduled effect list or a Twitch event, then the leaderboard script shall change nothing and return no effects.
- [x] **LB-097**: If the script runs from anything other than a Twitch event with Lurk points on together with End stream on or Giveaway set, then the leaderboard script shall report an error, change nothing and return no effects.
- [x] **LB-098**: When lurk points are awarded, the leaderboard script shall update the OBS text source when one is named, and post no chat message.
- [x] **LB-126**: The leaderboard script shall keep each viewer's last-seen lurk time in the `lurk_seen` table of the database, so that it survives a Firebot restart.
- [x] **LB-127**: If a viewer Twitch lists in chat has no last-seen time, or was last seen more than 2 minutes ago, then the leaderboard script shall award that viewer no lurk points and set their last-seen time to now.
- [x] **LB-128**: When a lurk run reads a chatter list that holds anyone who can be awarded, the leaderboard script shall remove the last-seen time of every viewer Twitch no longer lists and of every listed viewer who may not be awarded (LB-092).
- [x] **LB-130**: When the Twitch stream started event or the stream ended event runs the script, the leaderboard script shall remove every last-seen lurk time.
- [x] **LB-131**: The leaderboard script shall treat a viewer as a known bot when Firebot's Roles & Ranks restriction for the Known Bot role (`viewerlistbot`), run through the restriction manager the script is given for that viewer's Twitch user ID, succeeds.
- [x] **LB-132**: The leaderboard script shall keep each known bot answer in memory shared between runs for 24 hours, by Twitch user ID, and shall not keep an answer that failed or was not given within 3 seconds.
- [x] **LB-133**: If a viewer is a known bot, then the leaderboard script shall award no chat points, record no placement and no activity, and award no points for a fishing catch for them, and shall still count their subs, gifted subs, bits, raids and watch streaks. If the answer cannot be had within 3 seconds, the script shall treat the viewer as not a known bot.
- [x] **LB-134**: When a lurk run finds listed viewers with no kept known bot answer, it shall ask for up to 50 of them together, within 4 seconds, and shall award a viewer whose answer is missing nothing and give them no last-seen time that run; a viewer who is a known bot shall earn no lurk points and lose their last-seen time as LB-128 says.
- [x] **LB-135**: If a giveaway draw or practice run finds a candidate with no kept known bot answer, then the leaderboard script shall ask for them within 5 seconds, leave every known bot out of the draw, and, when any candidate still has no kept answer at the moment of the draw, including a viewer who became a candidate while the check ran, save nothing and post a message that the draw did not happen because Twitch or Firebot could not be asked.
- [x] **LB-136**: Where Firebot offers the script no restriction manager, the leaderboard script shall treat no viewer as a known bot.
- [x] **LB-137**: When a chat message or redemption waits for a known bot answer, the leaderboard script shall time it from when it arrived, and shall count a chat message in arrival order with the other chat messages, so that a later message with a kept answer cannot overtake it.
- [x] **LB-138**: When the Twitch stream started event or the stream ended event runs the script while a lurk run is waiting for known bot answers, that lurk run shall write nothing.

## Fishing points

- [x] **LB-102**: When the Twitch chat message event runs the script with a message from the fishing bot account that starts `@<name> you caught a <rarity> <fish> weighing <weight>kg worth <gold> gold`, with `a` or `an`, a one-word rarity and a fish name of one or more words, the leaderboard script shall award the named viewer 10 points per gold of the catch up to 1000, with `data` of type `fishing` holding the rarity, fish name, weight and gold, whether or not the stream is live.
- [x] **LB-103**: The leaderboard script shall read thousands separators in the weight and gold of a catch.
- [x] **LB-104**: The leaderboard script shall take a chat message as the fishing bot's only when the sender's username matches the Fishing bot account parameter, ignoring case, surrounding spaces and a leading `@`; and shall take no message as the fishing bot's while the parameter is missing or empty.
- [x] **LB-105**: The fishing bot account shall earn no chat points and no lurk points, and shall not win the giveaway, whether or not it is in Excluded usernames.
- [x] **LB-106**: When the named viewer's name can be a Twitch username, the leaderboard script shall find their user ID and display name from Twitch; otherwise, or when Twitch does not find them within 3 seconds, from the Firebot viewer database within a further 3 seconds.
- [x] **LB-107**: If the named viewer cannot be found, then the leaderboard script shall record nothing and write a line to Firebot's log, with no viewer names, saying a catch was not recorded.
- [x] **LB-108**: If the named viewer is the streamer account, the bot account, the fishing bot account or an excluded username, or the catch is worth no gold, or the event is simulated or fired manually, then the leaderboard script shall record nothing.
- [x] **LB-109**: When a catch earns points, the leaderboard script shall update the OBS text source when one is named, and post no chat message.
- [x] **LB-110**: When the setup file is imported, it shall ask for the fishing bot account and put the answer in the chat message event, the channel point redemption events, the lurk points timer and `!giveaway`, leaving the parameter empty everywhere when the question is left empty.
- [x] **LB-118**: The setup file shall hold its events in one active event set named `Leaderboard` with a fixed id, so importing it again replaces the set and its events in place.
- [x] **LB-119**: The setup file shall tag each of its four commands with a `Leaderboard` tag of a fixed id, and shall list that tag's definition for the `commands` tag list under `streamScriptsSortTags` for the installer to add.
- [x] **LB-120**: When the setup file is imported, it shall not ask for the name of the `First?` channel point reward, and no event of it shall filter on a reward name.
- [x] **LB-121**: When a Twitch channel point redemption event of LB-078 or LB-084 that is not simulated or fired manually (LB-026) runs the script with Place 1, 2 or 3 for a reward LB-140 accepts and for a viewer who is not the streamer account, the bot account, the fishing bot account or an excluded username as in LB-030, the leaderboard script shall record that placement as LB-001 does, skip a redemption ID it has already recorded, update the OBS text source as in LB-011 and LB-012, and post the chat message of LB-014. If the viewer is one of those accounts, then the leaderboard script shall record no placement.
- [x] **LB-139**: When the leaderboard script records points for a lurk, a giveaway, a fishing catch or a placement, it shall log them as [LOG-007](../logging/logging-specs.md) says: the kind, the points, the place or catch value and the reason, with no viewer name or id.
- [x] **LB-140**: When a Twitch channel point redemption event runs the script with Place 1, 2 or 3, the leaderboard script shall place the viewer only if the event's reward name equals, ignoring capitals and surrounding spaces, the title of the reward the service manages as [LBR-029](../placement-rewards/placement-rewards-specs.md) says (the saved `title` in `placement-rewards.json` until one is recorded, `First?` when there is none), and otherwise shall treat the run as any other redemption event (LB-114). In practice mode every such redemption counts.
