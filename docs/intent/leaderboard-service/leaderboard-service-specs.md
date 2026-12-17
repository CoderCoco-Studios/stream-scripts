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

- [x] **LBS-020**: When Firebot launches the service, it shall register two GET routes on Firebot's web server with the prefix `leaderboard`: the top 5 view at the empty route and the detailed view at `details`.
- [x] **LBS-021**: If Firebot refuses to register a route, then the service shall log an error naming the route.
- [x] **LBS-022**: If a request to either page comes from a source address that is not `127.0.0.1`, `::1` or `::ffff:127.0.0.1`, then the service shall answer `403` with a plain text body holding no leaderboard data and no viewer names.
- [x] **LBS-023**: If a request to either page has a `Host` header whose name is not `localhost`, `127.0.0.1` or `[::1]`, with or without a port, then the service shall answer `403` with a plain text body holding no leaderboard data and no viewer names.
- [x] **LBS-024**: While the page answers a request, it shall call only `read` and shall write nothing, except that a `read` that is the service's first load imports `points.json` as LBS-012 requires.
- [x] **LBS-025**: If the history cannot be read when a page is requested, then the service shall answer `503` with a page that says the leaderboard could not be read and reloads itself, shall log the failure without viewer names or viewer IDs, and shall show no earlier result.

## Page ranking

- [x] **LBS-026**: Both pages shall order viewers by the leaderboard's order (LB-009), shall show each viewer under the display name on their record with the latest `at` (LB-010), and shall score each Twitch user ID as the sum of the points on its records.
- [x] **LBS-027**: Where a page shows this month, it shall use only records whose `at` falls in the current calendar month in the streaming machine's local time, of every type of record.

## Top 5 view

- [x] **LBS-028**: When the top 5 view is requested, the service shall show two lists side by side, all-time and this month, each of at most 5 viewers with rank, name and points.
- [x] **LBS-029**: The top 5 view shall head the month list with the name of the current month.
- [x] **LBS-030**: While no records exist, the top 5 view's all-time list and the detailed view's all-time table shall say exactly `No points yet`, and while no records fall in the current month, the top 5 view's month list and the detailed view's month table shall say exactly `No points yet in <month name>`.
- [x] **LBS-031**: The top 5 view shall link to the detailed view.

## Detailed view

- [x] **LBS-032**: When the detailed view is requested with the query parameter `period` equal to `month`, the service shall show this month, and with any other value or none it shall show all-time.
- [x] **LBS-033**: The detailed view shall show one table of every viewer in the period, best first, with each viewer's rank, name and total points, and shall link to the other period and to the top 5 view.
- [x] **LBS-034**: The detailed view shall show each viewer's points in seven columns: Placements (records of type `placement`), Chat (`first-chat`, `top-chatter`), Lurk (`lurk`), Fishing (`fishing`), Quiz (`quiz`), Streaks (`watch-streak`, `sub-streak`) and Support (`sub`, `gift`, `bits`, `raid`).
- [x] **LBS-035**: Where any viewer in the period has a record of a type that LBS-034 does not name, the detailed view shall add an Other column that holds the points of those records.
- [x] **LBS-036**: Each row of the detailed view shall have its column values add up to the viewer's total points.
- [x] **LBS-037**: The detailed view shall show each viewer's number of first, second and third place redemptions.

## Page behaviour

- [x] **LBS-038**: Each page shall be a complete HTML page built by the service, with no script, that asks the browser to reload it every 10 seconds.
- [x] **LBS-039**: Each page shall escape every piece of text that comes from the history, including viewer names.
- [x] **LBS-040**: Each page response shall carry a content security policy that allows nothing but the page's own inline style, and a header that forbids caching.
