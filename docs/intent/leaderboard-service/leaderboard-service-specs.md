---
prefix: LBS
---

# Leaderboard service specs

"The service" is the leaderboard service, the startup script `leaderboard-service.js`. "The history" is `points.sqlite`, the leaderboard's database of point records. "The leaderboard script" is `leaderboard.js`.

## Script and handle

- [x] **LBS-001**: The service shall be a Firebot startup script (its manifest sets `startupOnly`) named `Leaderboard Service`, with no parameters.
- [x] **LBS-002**: When Firebot launches the service, it shall put on `globalThis`, under the key `Symbol.for("stream-scripts.leaderboard.service")`, an object holding `contract` with the value 1, `dataDir`, `read` and `update`.
- [x] **LBS-003**: The service shall own the history in the leaderboard script's Firebot script data folder, found as a sibling of the service's own folder and named by normalising the leaderboard script's manifest name the way Firebot does, and shall set `dataDir` to that folder.
- [x] **LBS-004**: The leaderboard script's manifest name and the service's lookup of the leaderboard script's data folder shall use one shared constant.

## Calls

- [x] **LBS-005**: When `read(dataDir, fn)` is called, the service shall run `fn` on the in-memory database, return its result and write nothing.
- [x] **LBS-006**: When `update(dataDir, fn)` is called and `fn` returns undefined, the service shall undo every change `fn` made to the database, save nothing and return undefined.
- [x] **LBS-007**: When `update(dataDir, fn)` is called and `fn` returns anything else, the service shall save the database (LBS-014) and return what `fn` returned.
- [x] **LBS-008**: The service shall run each call's `fn` to completion before running another call's, and each call shall see every change made by earlier calls, saved or not.
- [x] **LBS-041**: If `update(dataDir, fn)` is called and `fn` throws, then the service shall undo every change `fn` made to the database, save nothing and throw the same error.
- [x] **LBS-009**: If `read` or `update` is called with a `dataDir` other than the one the service owns, then the service shall throw an error and change nothing.

## Loading

- [x] **LBS-010**: When the service is first called, it shall load the history from `points.sqlite`, and it shall not load it when Firebot launches the service.
- [x] **LBS-011**: If `points.sqlite` cannot be read as a version 1 points database, including when any record in it is malformed, then the service shall throw the error from the call that needed it, leave the file unchanged and hold nothing, so that the next call tries to load again.
- [x] **LBS-012**: When the service first loads a folder that has no `points.sqlite` and has a `points.json`, it shall import that file as the leaderboard script does without the service (LB-017, LB-018).
- [x] **LBS-013**: While the data folder holds neither `points.sqlite` nor `points.json`, the service shall treat the history as empty and create no folder and no file until a call saves.

## Saving

- [x] **LBS-014**: When the service saves, it shall create the data folder if it is missing, write the whole database to a temporary file in that folder, and rename that file over `points.sqlite`.
- [x] **LBS-015**: If a save fails, then the service shall return the call's result as if it had succeeded, keep the change in memory so that every later call sees it, and log the failure to Firebot's log without viewer names or viewer IDs.
- [x] **LBS-016**: While a change is waiting to be saved, the service shall try to save it again every 5 seconds until a save succeeds.

## Changes to the file by someone else

- [x] **LBS-017**: Before running each call, the service shall compare the size and modification time of `points.sqlite` with those it recorded when it last loaded or saved the file.
- [x] **LBS-018**: If the size or modification time differ and no change is waiting to be saved, then the service shall load the history again, with the checks of LBS-011.
- [x] **LBS-019**: If the size or modification time differ and a change is waiting to be saved, then the service shall not save over the file, shall log an error without viewer names or viewer IDs, and shall keep the change in memory.

## Page routes and access

- [x] **LBS-020**: When Firebot launches the service, it shall register seven GET routes on Firebot's web server with the prefix `leaderboard`: the page at the empty route with its script at `app.js` and stylesheet at `app.css`, the OBS overlay at `overlay` with its script at `overlay.js` and stylesheet at `overlay.css`, and the standings at `data`. It also registers the `placement` routes of LBR-019.
- [x] **LBS-021**: If Firebot refuses to register a route, then the service shall log an error naming the route.
- [x] **LBS-022**: If a request to any route comes from a source address that is not `127.0.0.1`, `::1` or `::ffff:127.0.0.1`, then the service shall answer `403` with a plain text body holding no leaderboard data and no viewer names.
- [x] **LBS-023**: If a request to any route has a `Host` header whose name is not `localhost`, `127.0.0.1` or `[::1]`, with or without a port, then the service shall answer `403` with a plain text body holding no leaderboard data and no viewer names.
- [x] **LBS-024**: While the service answers a request on any route other than a POST to `placement` or `clear`, it shall call only `read` and shall write nothing, except that a request for `data` may start the Known Bot check of LBS-044, and that a `read` that is the service's first load imports `points.json` as LBS-012 requires.
- [x] **LBS-025**: If the history cannot be read when `data` is requested, then the service shall answer `503` with a JSON body that says the leaderboard could not be read, shall log the failure without viewer names or viewer IDs, and shall show no earlier result.

## Page ranking

- [x] **LBS-026**: The standings shall order viewers by the leaderboard's order (LB-009), shall show each viewer under the display name on their record with the latest `at` (LB-010), and shall score each Twitch user ID as the sum of the points on its records.
- [x] **LBS-027**: The standings for this month shall use only records whose `at` falls in the current calendar month in the streaming machine's local time, of every type of record.
- [x] **LBS-029**: The standings shall carry the name of the current month.
- [x] **LBS-030**: While no records exist, the all-time standings shall hold no viewers, and while no records fall in the current month, the month's standings shall hold no viewers.

## Standings columns

- [x] **LBS-032**: The standings shall hold two periods, all-time and this month, each with its own viewers and its own column titles.
- [x] **LBS-033**: Each period shall list every viewer in it, best first, with each viewer's name and total points.
- [x] **LBS-034**: Each viewer's points shall be split into seven columns: Placements (records of type `placement`), Chat (`first-chat`, `top-chatter`), Lurk (`lurk`), Fishing (`fishing`), Quiz (`quiz`), Streaks (`watch-streak`, `sub-streak`) and Support (`sub`, `gift`, `bits`, `raid`).
- [x] **LBS-035**: Where any viewer in a period has a record of a type that LBS-034 does not name, that period shall add an Other column that holds the points of those records.
- [x] **LBS-036**: Each viewer's column values shall add up to the viewer's total points.
- [x] **LBS-037**: Each viewer shall carry their number of first, second and third place redemptions (later places count for points only).
- [x] **LBS-038**: The service shall leave logging an award to the script that makes it, which logs it as [LOG-007](../logging/logging-specs.md) says (LB-139, QZ-059); the service itself logs its start, its failed saves and its page and route faults.

## Known Bots

- [x] **LBS-042**: The history shall keep a list of viewer IDs that Firebot has reported as Known Bots, in a `known_bots` table added beside `points` without a new `user_version`.
- [x] **LBS-043**: The standings, their columns, the Top 5 shown by the page and overlay, and the leaderboard script's own standings shall leave out every listed viewer and delete no record.
- [x] **LBS-044**: When the standings are requested and no check has started in the last minute, the service shall ask Firebot about up to 50 viewers with records that it has no answer for within the last day, add those Firebot reports as Known Bots to the list, and answer the request without waiting for Firebot.
- [x] **LBS-045**: While Firebot offers no way to check Known Bots, or does not answer, the service shall list nobody and shall answer the standings as it does without the check.

## Clearing

- [x] **LBS-046**: When a `POST` to `clear` comes from the page this server served with `confirm=clear`, the service shall save a copy of the history in its data folder as `points-before-clear-` followed by the local date and time and `.sqlite`, delete every points record and every stream, chatter, lurk and activity record, keep the Known Bots list, and answer with the number of points records removed and the name of the copy.
- [x] **LBS-047**: If a `POST` to `clear` does not come from the page this server served, or lacks `confirm=clear`, then the service shall delete nothing and shall answer `403` or `400`.
- [x] **LBS-048**: If the copy cannot be saved, then the service shall delete nothing and shall answer with an error saying the copy could not be saved.

