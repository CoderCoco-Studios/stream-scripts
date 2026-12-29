---
parent: high-level-design
prefix: PRC
---

# Practice mode

## Context and Design Philosophy

The leaderboard and the quiz only do their work while a stream is live: points are counted
for chat only after Firebot says the stream is online, the `First?` reward exists only while live,
and the quiz asks questions only to a live chat. That makes every change to them hard to check by
hand. The streamer has to go live, wait for real viewers and real redemptions, and cannot see
what a busy stream would look like without having one.

Practice mode lets the streamer try all of it on the streaming machine with no stream running.
It pretends the stream is live, gives the scripts made-up viewers, and lets the streamer play
those viewers from the web page: send a chat message, redeem `First?`, answer a quiz question,
and move the clock forward. The points, the reward's places and the chat messages that result come
from the real script code, so what the streamer sees is what a stream would do.

The scripts already receive Firebot's helpers (the live check, the chatter list, user lookups, chat
sending, the clock) as arguments rather than reaching for them, and the quiz takes all its
dependencies as one object. Practice mode therefore supplies a pretend Firebot to the real
code. It changes no scoring rule, and the one place the scripts ask "is this a practice stage?" is the log: a
practice run writes no log file (PRC-055). The scoring code is the code that runs on stream.

Practice points never reach the real standings. They are kept in a folder of their own, shown
on a screen that says plainly it is practice, and wiped with one button.

## What is real and what is pretend

| Part | In practice mode |
|---|---|
| Counting chat, lurk points, first chat, top chatter, placements | Real script code |
| Quiz questions, hints, answers, scoring and winners | Real quiz code |
| Points database | A separate practice database in a folder of its own |
| Whether the stream is live, the stream's start time | Pretend: practice begins a pretend stream and ends it |
| Time | Pretend clock the streamer can move forward in steps, so a 40-minute quiz round or a lurk minute passes in a click |
| Viewers | Pretend: made up, and the streamer may add their own names |
| Chat messages the bot would send | Shown in a practice chat log; nothing is sent to Twitch |
| The `First?` reward on Twitch | Not touched by practice (see the Show and Hide buttons below). Practice shows a practice copy of the reward with the real settings (title, cost, places) and how many places are taken. A viewer who has redeemed once is refused a second redemption by practice mode's own rule, which stands in for Twitch's limit per viewer. Twitch's behaviour is not reproduced beyond that |
| Known Bots, excluded users | Settings are read from the real configuration; viewers are never Known Bots unless the streamer marks them |

Anything practice mode cannot show without Twitch, such as a reward appearing on the Twitch
channel page, still needs Twitch: either a live stream or the Show and Hide buttons in Settings. The page says so.

## The practice stage

The leaderboard service holds one practice stage while the streamer practices. A stage is a
pretend stream with its own state:

- a practice folder inside the service's data folder, holding its own database (`practice/points.sqlite`),
- a pretend clock,
- a pretend Firebot: the modules the scripts read, answering from the stage (live or not, who is
  in chat, who a name belongs to) and recording what the bot says,
- a list of pretend viewers.

Calls to the leaderboard script go through its normal `run` entry with a request built by the
stage, pointing at the practice folder. The script opens that folder directly, as it does when
no service is running, so the real history is never read or written. The stage's own database is
read back for the practice standings.

The service starts and ends a stage on request and keeps at most one. Closing Firebot ends the
stage; the practice folder stays until it is wiped, so a stage can be picked up again.

### Pretend viewers

A stage starts with a dozen made-up viewers with names that cannot be real accounts and are marked
as practice in every list. The streamer can add more by name, and remove them. Every action in
practice mode is performed *as* one chosen viewer.

### Actions

| Action | What it runs |
|---|---|
| Start stream, end stream | The leaderboard script's stream online and offline handling |
| Viewer sends a chat message | The leaderboard script's chat run, as the chat trigger runs it, and the quiz's chat handling |
| Viewer is seen lurking | The one-minute lurk run, for the viewers chosen |
| Viewer redeems `First?` | The leaderboard script's redemption run for that reward |
| Viewer redeems a quiz reward | The quiz's redemption handling |
| Move the clock forward | Advances the pretend clock by 1, 5, 10 or 40 minutes and lets everything due in that time happen, one tick at a time |
| Wipe practice | Deletes the practice folder |

Each action returns what it caused: points awarded, the viewer's place, what the bot said. The
page shows these in the practice chat log and the practice standings.

### The quiz in practice

The quiz is its own startup script with its own engine, so it keeps its own half of practice. It
builds a second quiz engine whose dependencies are the stage's: the pretend clock, the pretend
chat, a points award into the practice folder and a pretend live check. Questions come from the
quiz's own question source as they do on a stream. The quiz script puts a factory on `globalThis` under the key `Symbol.for("stream-scripts.quiz.practice")`
when it starts. When a stage is created and the factory is there, the stage asks it for a practice
quiz and hands it the stage's pretend clock, timers, chat and award. A stage that finds no factory
does without a quiz, and its quiz actions say so. The quiz engine takes its timers from its
dependencies and uses real ones unless it is given others, so the stage's pretend timers can run a
round's hints and its end as the pretend clock moves.

### Pretend time and memory

The leaderboard script reads the time in many places and keeps a little memory between runs (whether
the stream is live, Known Bot answers, the database it last checked). A stage runs each script call
inside a context that makes the script read the stage's time and the stage's own memory instead.
Calls the stage did not make never see the context, so a real Firebot event arriving in the middle
of practice reads real time and real memory. The context is carried through everything a call waits
for, so nothing in a call can step outside it.

## Showing the reward on Twitch offline

Separate from practice, the `First?` Settings screen gets a *Show on Twitch now* button and a *Hide*
button. Show creates the reward if it is missing and enables it, whatever the stream's state, using the
cost and places in Settings, so the streamer can look at it on their Twitch channel. Hide disables it.
The reward is real while shown: any viewer may redeem it, and a redemption earns real points. The next
Stream Offline event hides it and the next Stream Online event shows it again, as before. The button is
there because the reward otherwise exists only while the streamer is live; whether Twitch lets viewers
redeem while offline is Twitch's rule and is not checked here.

## The page

Practice is a screen of the web interface, beside Standings, Quiz and Settings. It has:

- a banner on every practice view: *Practice mode. Nothing here is real. Points go to a practice
  list, not your standings.*
- the stream controls: start, end, and the pretend clock with its step buttons,
- the viewer list, with one chosen viewer to act as,
- the action buttons for that viewer,
- the practice chat log, newest at the bottom, showing viewers' messages and what the bot said,
- the practice standings, the same view as the real standings, taken from the practice database,
- a `First?` panel: the reward as it would appear (title, cost, places), and who took which place,
- a Wipe button that asks before deleting.

The practice routes are on the same address as the standings page, are answered only for the
streaming machine and only from the page the service served (as the `placement` settings route is),
and change nothing outside the practice folder.

## Scripted scenarios in tests

The stage is also a small library, so a test can run a whole pretend stream in a few lines:
start the stream, play viewers, move the clock, read the practice standings. The test suite
carries scenarios that check, for example, that ten viewers redeeming `First?` earn 500, 300, 100
and 50 points down to the tenth place, that a quiz round plays out across a pretend 40 minutes, and
that nothing a stage does touches the real folder. These run in the normal `npm test`, so
changes to the scripts are checked against a whole stream without a Firebot.

## Build and delivery

The stage and its routes belong to the leaderboard service
(`firebot/leaderboard/src/practice.ts`), built into `leaderboard-service.js`. The quiz's half
(`firebot/quiz/src/practice.ts`) is built into `quiz.js`. The screen belongs to the web interface.
Nothing new is installed: practice is part of the scripts the installer already delivers.

## Documentation

A streamer-facing guide on the documentation site and the Mintlify docs explains how to open
Practice, what each action does, and what still needs a real stream (see the table above).

## Decisions & Alternatives

| Decision | Chosen | Alternatives Considered | Rationale |
|----------|--------|------------------------|-----------|
| How to run without a stream | Give the real code a pretend Firebot | A "test mode" flag inside the scripts that changes their behaviour; a separate copy of the scoring | The scripts already take Firebot's helpers as arguments, so scoring needs no flag (only the log asks whether it runs in practice), and what is practised is what runs on stream |
| Where practice points go | A separate practice database in the service's data folder | The real database with a marker; a database in memory only | The real standings can never be touched; a folder survives a restart so a session can be resumed; wiping is deleting a folder |
| Who runs the actions | The streamer from the web page, plus the same stage in tests | Automated scenarios only; a page only | The streamer asked to see features themselves; tests catch regressions without anyone clicking |
| Time | A pretend clock moved by the streamer | Real time with a shortened timer; no clock | A 40-minute quiz round and a lurk minute pass in a click, with no waiting |
| The quiz | Its own practice half, reached through `globalThis` | Bundling the quiz engine into the service; stubbing the quiz out | Scripts are separate bundles that already meet through `globalThis`; the engine stays in one place |
| The `First?` reward in practice | A practice copy; Twitch untouched | Creating the real reward during practice | Practice must never change anything real |
| Seeing the real reward offline | Separate Show and Hide buttons on the `First?` Settings screen | Showing it as part of practice; creating it only when live | The streamer asked to see the reward; keeping it apart from practice keeps practice safe, and the buttons say that the reward is then real |
| Pretend time for the script | A context the stage runs a call inside, giving time and memory | Passing a clock through every function; fake timers | The script reads time in many places and the context reaches them all without changing each signature |

## Open Questions & Future Decisions

### Open
1. The number of pretend viewers a stage starts with (a dozen is proposed).
2. Whether practice sessions need exporting, for example the chat log as a file.

### Deferred
1. Replaying a recorded real stream as a scenario.
