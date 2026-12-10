# Leaderboard specs

## Recording

- [x] **LB-001**: When the leaderboard script runs with Place 1, 2 or 3 from a channel reward redemption that carries a Twitch user ID, it shall append one point record holding a unique `id`, the `userId`, the display name (or the username when there is no display name) as `user`, the time as `at`, `points`, and `data` with type `placement`, the place and, when the redemption has one, the redemption ID.
- [x] **LB-002**: The leaderboard script shall award 500 points for place 1, 300 for place 2 and 100 for place 3.
- [x] **LB-003**: If the leaderboard script runs from anything other than a channel reward redemption that carries a Twitch user ID, then it shall record nothing.
- [x] **LB-004**: If a redemption ID is already recorded, then the leaderboard script shall not record it again.
- [x] **LB-005**: If the Place parameter is blank, missing or not 0, 1, 2 or 3, then the leaderboard script shall report an error, record nothing and return no effects.

## Storage

- [ ] **LB-006**: The leaderboard script shall keep point records in the SQLite database `points.sqlite` in its Firebot script data folder, creating the folder and database when the first record is written.
- [ ] **LB-007**: If `points.sqlite` exists but cannot be read as a version 1 points database, including when any record in it is malformed, then the leaderboard script shall report an error, leave the file unchanged and return no effects.
- [ ] **LB-017**: When `points.sqlite` does not exist and `points.json` does, the leaderboard script shall copy every record from `points.json` into `points.sqlite` and rename the file to `points.json.imported`.
- [ ] **LB-018**: If `points.json` is due for import but cannot be read in full as a version 1 record file, then the leaderboard script shall report an error, leave it unchanged, create no database and return no effects.

## Ranking

- [x] **LB-008**: The leaderboard shall score each Twitch user ID as the sum of the points on all its records, whatever their type or age.
- [x] **LB-009**: The leaderboard shall order viewers by score, then number of first places, then second places, then third places, all highest first, then by name ignoring case.
- [x] **LB-010**: The leaderboard shall show at most 5 viewers, each under the display name on the record with their latest `at`.

## Display

- [x] **LB-011**: When the leaderboard script runs with a text source name, it shall return a Set OBS Source Text effect holding the line `🏆 Leaderboard` followed by one `<rank>. <name> - <score> pts` line per viewer shown.
- [x] **LB-012**: If the text source name is empty or only spaces, then the leaderboard script shall return no OBS effect.
- [x] **LB-013**: When the leaderboard script runs with Place 0, it shall return a chat message from the bot account of the form `🏆 1. <name> (<score>) | 2. <name> (<score>)`.
- [x] **LB-014**: When the leaderboard script runs with Place 1, 2 or 3, it shall post no chat message.
- [x] **LB-015**: While no records exist, the leaderboard script shall show exactly `No points yet`, with no heading or prefix, in OBS and in chat.
- [x] **LB-016**: The leaderboard script shall give every parameter a title.
