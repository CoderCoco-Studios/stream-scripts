---
prefix: PRC
---

# Practice mode specs

"The stage" is the practice stage the leaderboard service holds while the streamer practices. "The practice folder" is the folder `practice` inside the service's data folder. "A practice viewer" is a pretend viewer of the stage. "The real folder" is the service's data folder itself.

## The stage

- [x] **PRC-001**: When a start-practice request is accepted, the service shall create one stage with the practice folder, a pretend clock set to the current time, the starting practice viewers and the stream not live.
- [x] **PRC-002**: While a stage exists, a start-practice request shall change nothing and shall answer the existing stage.
- [x] **PRC-003**: The stage shall be kept in memory only, so that closing Firebot ends it and leaves the practice folder as it is.
- [x] **PRC-004**: When a stage is started and the practice folder holds a database, the stage shall use that database.
- [x] **PRC-005**: The stage shall start with 12 practice viewers whose names carry a `practice_` prefix, so that they cannot be taken for a real viewer.

## Keeping practice apart from the real history

- [x] **PRC-006**: The stage shall run every script call with the practice folder as the script's data folder, and shall never pass it the real folder.
- [x] **PRC-007**: The service shall not read, write or hold the practice database in the real database's memory copy.
- [x] **PRC-008**: When a stage runs any action, the real folder's `points.sqlite` shall be byte for byte as it was before.
- [x] **PRC-009**: When the wipe request is accepted, the service shall end the stage, delete the practice folder and nothing else, and answer that practice is empty.

## The pretend Firebot

- [x] **PRC-010**: While the stream is live, the stage's pretend Firebot shall answer a live-stream lookup with a stream that started at the pretend start time, and while it is not live, with no stream.
- [x] **PRC-011**: The pretend Firebot shall answer a chatter list with the practice viewers who have been active in the last 5 pretend minutes, and a user lookup with the practice viewer of that name.
- [x] **PRC-012**: The pretend Firebot shall answer that a practice viewer is a Known Bot only when the streamer has marked them as one.
- [x] **PRC-013**: When a script asks the pretend Firebot to send a chat message, the stage shall add it to the practice chat log as sent by the bot and shall send nothing to Twitch.
- [x] **PRC-014**: The stage shall never call Twitch's reward API, nor any other call to Twitch.

## Actions

- [x] **PRC-015**: When the streamer starts the stream, the stage shall mark it live at a pretend time later than every record already made (moving the clock forward when needed, so the places of an earlier stream do not count in this one) and run the leaderboard script's stream-online handling.
- [x] **PRC-016**: When the streamer ends the stream, the stage shall run the leaderboard script's stream-offline handling and mark it not live.
- [x] **PRC-017**: When a practice viewer sends a chat message, the stage shall add it to the practice chat log, then run the leaderboard script's chat run for that viewer and the quiz's chat handling, and answer the points that resulted.
- [x] **PRC-018**: When practice viewers are marked as lurking, the stage shall run the leaderboard script's lurk run for them at the pretend time.
- [x] **PRC-019**: When a practice viewer redeems `First?`, the stage shall run the leaderboard script's redemption run for that viewer and answer their place, the points and the bot's message.
- [x] **PRC-020**: If a practice viewer who already holds a place in the pretend stream redeems `First?` again, then the stage shall refuse the redemption as Twitch's limit per viewer would, and shall run nothing.
- [x] **PRC-021**: If the places set for the reward are all taken, then the stage shall refuse a further `First?` redemption as Twitch's limit per stream would, and shall run nothing.
- [x] **PRC-022**: If the stream is not live, then the stage shall refuse a `First?` redemption.
- [x] **PRC-023**: When a practice viewer redeems a quiz reward, the stage shall give the redemption to the quiz's practice engine as the redemption event would.
- [x] **PRC-024**: When the streamer moves the clock forward by a number of minutes, the stage shall advance the pretend clock one minute at a time, running the lurk run for the viewers marked as lurking and the quiz engine's due work at each minute, in order.
- [x] **PRC-025**: If an action fails inside a script, then the stage shall answer the failure and the pretend state as it is, and shall not end.
- [x] **PRC-026**: When the streamer adds a practice viewer with a name, the stage shall add them with the `practice_` prefix; when they remove one, the stage shall remove them from the viewer list only and keep their points.

## The quiz in practice

- [x] **PRC-027**: When the quiz script starts, it shall put a factory on `globalThis` under `Symbol.for("stream-scripts.quiz.practice")`, and each time a pretend stream starts, the stage shall look the factory up and, when it is there, ask it for a practice quiz, so a quiz loaded after the stage was created takes part in the next pretend stream.
- [x] **PRC-028**: The practice quiz shall be a second quiz engine whose clock, timers, chat, live check and award go to the stage, and which awards into the practice folder, never through the service's real history.
- [x] **PRC-029**: Where the stage finds no factory, the stage shall do without a quiz, shall answer a quiz action that the quiz is not running, and a stream shall run as before.
- [x] **PRC-030**: The practice quiz engine shall use the real quiz settings and question source, and its questions and winners shall not be added to the real quiz's asked list or winners.

## Practice routes

- [x] **PRC-031**: When Firebot launches the service, it shall register under the prefix `leaderboard` a GET route `practice` for the stage's state, a GET route `practice-standings`, and a POST route `practice` that takes an `action`, all of them separate from the standings and `placement` routes.
- [x] **PRC-032**: If a practice request is not from the streaming machine as LBS-022 and LBS-023 say, or a request that changes the stage does not come from the page the service served, then the service shall answer `403` and change nothing.
- [x] **PRC-033**: When the state is requested, the service shall answer whether a stage exists, whether the stream is live, the pretend time, the practice viewers, the chat log, and the `First?` panel's title, cost, places and who holds each.
- [x] **PRC-034**: When the practice standings are requested, the service shall answer the standings in the form of the real standings, taken from the practice database.
- [x] **PRC-035**: If an action names a viewer who is not on the stage, or a number of minutes that is not 1, 5, 10 or 40, then the service shall answer `400` with a JSON `error` and change nothing.

## The page

- [x] **PRC-036**: The practice screen shall show, on every view, a banner saying that practice points go to a practice list and not to the standings.
- [x] **PRC-037**: The practice screen shall offer the actions of PRC-015 to PRC-026 with the chosen viewer, and shall show the chat log, the practice standings and the `First?` panel as PRC-033 and PRC-034 answer them.
- [x] **PRC-038**: When the streamer presses Wipe, the screen shall ask for confirmation before it sends the wipe request.
- [x] **PRC-039**: The practice screen shall say that a reward appearing on the Twitch channel still needs a live stream.

## Scenarios in tests

- [x] **PRC-040**: The stage shall be usable without the web page, so a test can start a stage over a temporary folder, play actions, and read the practice standings.
- [x] **PRC-041**: The test suite shall hold a scenario in which ten practice viewers redeem `First?` in turn and earn 500, 300, 100 and then 50 points each, and an eleventh is refused.
- [x] **PRC-042**: The test suite shall hold a scenario in which a quiz round starts, runs across a pretend 40 minutes, and awards its winner into the practice folder only.

## Pretend time and memory

- [x] **PRC-043**: While the stage runs a script call, every time the script reads, in that call and in everything the call waits for, shall be the pretend time.
- [x] **PRC-044**: While the stage runs a script call, the script's memory kept between runs (its answer to whether the stream is live, its Known Bot answers, its lurk count of stream starts and ends, and the database it last checked) shall be the stage's own, so practice neither reads nor changes the real one.
- [x] **PRC-045**: A script call that the stage did not make shall read real time and the real memory.
- [x] **PRC-046**: Where the quiz engine is given timers, it shall set its tick and its round's hint and end timers on them; where it is given none, it shall use real timers.
- [x] **PRC-047**: When the stage moves the pretend clock, it shall fire the stage's pretend timers that fall due, earliest first, with the pretend clock at each timer's time while it fires.

## Showing the reward on Twitch offline

- [x] **PRC-048**: When the service launches, it shall register a POST route `placement-preview` under the prefix `leaderboard`, which the `First?` Settings screen uses to show or hide the reward whatever the stream's state.
- [x] **PRC-049**: When a valid request with `show` true is accepted and the `First?` settings are switched on, the service shall create the reward if it is missing and enable it with its cost and limits as LBR-006 and LBR-008 say, without asking whether the stream is live.
- [x] **PRC-050**: When a valid request with `show` false is accepted, the service shall disable the reward when Firebot can change it, and shall create nothing.
- [x] **PRC-051**: If `show` is `true` while the `First?` settings are switched off, or `show` is not `true` or `false`, then the service shall answer `400` with a JSON `error` and change nothing.
- [x] **PRC-052**: If a request to the preview route is not from the streaming machine, or does not come from the page the service served, then the service shall answer `403` and change nothing.
- [x] **PRC-053**: A reward shown offline shall be disabled by the next Stream Offline event and enabled again by the next Stream Online event, as LBR-010 and LBR-011 say.
- [x] **PRC-054**: The Settings screen shall offer buttons to show and to hide the reward, and shall say beside them that while it is shown, any viewer may redeem it and that redemptions are real and earn real points.
- [x] **PRC-055**: A script call made by the stage shall write no log file, and shall create no folder outside the practice folder.
