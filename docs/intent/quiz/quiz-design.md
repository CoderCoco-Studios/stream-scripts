---
parent: high-level-design
prefix: QZ
---

# Quiz

## Context and Design Philosophy

The streamer wants chat to have a reason to stay and talk, and a reason to know the streamer's
own channel. At random, the stream posts a trivia question, and the first viewer to answer it
correctly wins points on the [leaderboard](../leaderboard/leaderboard-design.md). Questions are
rated in stars. A viewer can also spend channel points to trigger a question from a category of
their choice, and the amount they spend sets the stars, and so what the question is worth.

Questions come from two places: a free trivia service, so the quiz works with no setup, and the
streamer's own questions about the channel, which can be worth more. The streamer manages their
own questions and the quiz settings on a web page served from Firebot.

Quiz points are worth more than chatting: a one-star question is worth 1,000 points, the same as
the most a viewer can earn for chatting in a stream. They count towards the monthly giveaway,
because a viewer can redeem for more questions and the streamer wants that to count as taking part.

## The script

One Firebot startup script, `quiz.js`, with no parameters. Firebot starts it once and keeps it
running, so it holds the open question, runs the timer and listens for events itself. It needs no
Firebot event or effect set up by the streamer, apart from the channel point reward below.

It uses these things Firebot hands to a startup script:

| Firebot provides | The quiz uses it to |
|---|---|
| `eventManager` | Hear chat messages and channel point redemptions |
| `twitchApi.chat` | Post questions, hints and results in chat as the bot |
| `httpServer` | Serve the [manage page](#the-page) |

Points are written as ordinary leaderboard records through the
[leaderboard service](../leaderboard-service/leaderboard-service-design.md)'s handle, so the
service stays the one owner of the history. Without the service the quiz does not run, and it says
so in Firebot's log.

## A round

A round is one question, from being posted to being won or timing out. Only one round is open at a
time. The steps below are an open race. A [one-guess round](#one-guess-rounds) shares step 1 and
differs in the rest.

1. **Start.** A round starts on a timer (every 40 minutes while the stream is live, and only if
   someone chatted in the last 5 minutes), or from a redemption. The bot posts the question, its
   stars and its category.
2. **Hints.** Each minute the bot posts a hint. When the question has hint phrases, it posts the
   next one in order. When it has none, or it has run out, the bot instead shows the answer with
   more of its letters revealed each time, such as `_ a r _ s`, then `M a r _ s`. Spaces and
   punctuation are always shown. A question from the trivia service has no hint phrases, so it
   always uses letters. A trivia question is either multiple choice or true/false, and has options; the bot does not post
   them with the question, because the first letters of the answer would let viewers pick the
   matching option. They come in the last hint of the round, in place of its letters, as a final
   help; letters shown earlier stay in chat, which is the intended last-minute help. A round with
   no hint posts the options right after the question. So does a question that cannot be read
   without them, such as "Which of the following is NOT a real element?" (it points at the
   options with wording like "of the following" or "of these"); its later hints are letters.

   **Local AI check.** The wording check misses questions that read fine alone but still need the
   options. When the streamer turns on the local AI check on the page, a small model running on
   the streaming machine through [Ollama](https://ollama.com) reads the text of each trivia question that has
   options and the wording check passed over, and says whether the question can be understood
   without them. If it cannot, the options are posted with the question. About 2 minutes before a timed round is due the quiz asks the model to
   load, because a model that has not run for a while can take far longer than the limit to load
   the first time. The check runs once, when the round is about to open, with a 15 second limit. It is off by default, needs a download the
   streamer chooses to make, and never stops a round: a missing model, a slow answer or an
   error is logged once and the round opens as if the check were off. The question can be posted up
   to 15 seconds later while the check waits; the round's time starts when it is posted. Only the question's text goes
   to the model, never to a model that Ollama runs on a remote host (the quiz asks Ollama about the model first), at an address the page limits to the streaming machine, and the model
   is told to unload as soon as it answers, so it takes no memory while the streamer plays.
3. **Answers.** Every chat message while an open-race round is open is checked as an answer.
4. **Win.** The first correct answer closes the round. The bot names the winner and their points,
   and the points are recorded.
5. **Time out.** After 5 minutes with no correct answer the bot reveals the answer and the round
   closes.

The streamer and bot accounts, Known Bots and the usernames the streamer lists on the quiz page can neither
win nor start a quiz by redemption. Their messages are never checked as answers.

### One-guess rounds

Some questions are a pick, not a recall: a true or false question, and a multiple-choice question
whose options are posted with it (because the round has no hint, or the question cannot be read
without them). Hints add nothing to these, and a race would turn into viewers copying each
other's pick, so these rounds run differently:

- The bot posts the question with its options and no hints, and says how long answers are
  accepted.
- Each viewer gets one guess: their first message that is one of the options. Later messages from
  them are ignored, and the bot says nothing about guesses while the round is open.
- The round lasts a guess window, 90 seconds by default, and always lasts all of it. Chat is often
  small and slow to notice a question, so the window is long enough to read the options and pick. Then
  the bot posts the answer, and every viewer who guessed it gets points, scaled by when they
  guessed: all of the question's worth at the instant it was posted, falling in a straight line
  to half of it at the end of the window. Copying someone costs time, so a copier earns less.

A multiple-choice question whose options arrive only in the last hint stays an open race: its
hints are the point of the round, and the options are a late help. The trivia service supplies
both multiple-choice and true or false questions.

### Answers

A message matches when, after both are normalised, they are equal, or differ by a slip as small as one letter in a longer answer. Normalising ignores capitals,
punctuation and a leading "the", "a" or "an". A question can list extra accepted answers. A
question marked as a quote is normalised for capitals and punctuation only, and then has to be
exact in spelling. Short answers, answers with a digit in them and quotes never accept a spelling mistake.

### Points

A question's worth is `1,000 × stars`, for any whole number of stars. The streamer can set a
different worth for a particular star level on the page. The winner earns that worth scaled by
speed: all of it for an answer in the first minute, falling in a straight line to half of it at
the end of the round, rounded to a whole number.

The record is a `quiz` point type holding the stars, the category, where the question came from
and how many seconds the answer took. The leaderboard counts it as points earned by playing, so it
counts towards the giveaway. The standings page lists quiz points as their own column.

## Redemptions

A channel point reward has one fixed cost, so each star level a viewer can buy is a reward of its
own: a quiz reward. On the page the streamer lists the quiz rewards they want, each with a name, a
cost and the stars it buys, such as "Quiz, 1 star, 500 points" and "Quiz, 3 stars, 1,500 points". The
quiz creates them, so the streamer never sets one up by hand. Each asks the viewer for text, which
is the category they want.

The quiz creates a reward through Firebot's own Twitch connection, which is what lets it change the
reward later. It keeps each reward's ID with its settings, creates any that are missing when it
starts or when the streamer adds one on the page, updates one when the streamer changes its name or
cost, and deletes one when the streamer removes it. A reward the streamer deleted in Twitch is
created again at the next start. It never touches a reward it did not create.

| Situation | What happens |
|---|---|
| No round is open | The question starts at once |
| A round is open | The redemption waits, in order, and starts when the round closes. At most 5 wait |
| The category is not recognised | The bot says so and lists the categories. The redemption is not asked again |
| No question has those stars in that category | The bot picks the nearest star level that has one and says so |
| No question can be found at all | The bot says so in chat |

**Pausing the rewards.** While a round is open the quiz pauses every quiz reward, so viewers see
them as paused and cannot redeem them, and it unpauses them when the round closes. They are paused,
not disabled, so they stay visible. It also unpauses them when it starts, so a Firebot that closed
mid-round does not leave them paused. If Twitch refuses, the quiz logs it once and relies on the
waiting line above. A redemption made in the moment before the pause still waits in the line.

Refunding a redemption is the streamer's to do in Twitch. The quiz does not cancel one.

## Questions

**Trivia service.** The quiz fetches questions from the Open Trivia Database, a free service
that needs no key and sorts questions into categories and easy, medium and hard difficulties.
These map to one, two and three stars. It is a request over the internet, so a failure to reach it
is logged and the quiz uses the streamer's own questions instead.

**The streamer's own.** Each has a question, an answer, optional extra accepted answers, optional hint phrases in the order they are given, a
category, a star level (any whole number from one up, so the streamer can add a six-star question
as they go) and whether it is a quote. They are kept in the quiz's script data folder, which
installing an update leaves alone.

**Choosing a question.** When a round starts, the quiz first picks where the question comes from,
the streamer's own questions or the trivia service, at random and weighted towards the streamer's
own: by default three times as likely, a ratio the streamer can change on the page. The weight
applies only when both have a question that fits, so a category the streamer has no question for
comes from the trivia service.

The streamer's own questions go on a rotation. Within a star level and category, the quiz picks
the question asked longest ago, or never asked, so every question is used once before any is used
again, across streams. When it was last asked is kept with the questions, in the quiz's script
data folder.

No question is asked twice in one stream, from either source. A stream starts when the stream goes
live and ends when it goes offline, and the quiz keeps what it asked in that stream in memory. A
question from the trivia service that was already asked is skipped for another, and the service is
asked for a fresh batch when a batch runs dry. If every question that fits has already been asked
this stream, the bot says so in chat and no round starts.

## The page

The streamer manages the quiz in the Quiz section of the plugin's [one application](../web-ui/web-ui-design.md#one-application), which the leaderboard service serves. The quiz serves only the `data` route and the change routes under `/integrations/quiz/`, answering only
requests from the streaming machine, as the standings do, and its page address redirects to the Quiz section. In that section the streamer:

- adds, edits and deletes their own questions, with stars, category, quote and hint phrases;
- sets how often questions come, how long a round lasts, the hint interval, how much more often their own questions come up, the worth of each star
  level, the quiz rewards, each with its cost and stars;
- lists the usernames that cannot win or start a quiz, and turns the trivia service and the whole quiz on or off;
- sees the open round and the last winners.

The page is a React interface from the shared [web UI](../web-ui/web-ui-design.md) package, embedded
in the quiz script. The quiz serves it as a small HTML shell with its script and stylesheet, and
answers `data` with the open round, the last winners, the streamer's questions and the settings,
without viewer IDs. Each change is a `POST` that answers with the new `data`, or with why it was
refused.

Changes made on the page go through requests that change data, so the page accepts them only from
the streaming machine and only from a page it served itself.

## What the quiz does not do

- A round open when Firebot closes is dropped. Nothing is awarded for it.
- It does not run when the stream is not live, except for a redemption.
- It does not refund redemptions, or pick the category for the viewer.

## Decisions & Alternatives

| Decision | Chosen | Rejected | Why |
|---|---|---|---|
| Where it runs | A startup script that hears events itself | A script run on each Firebot event, as the leaderboard script is; putting it in the leaderboard script | A round has a clock and an open question that must outlive any one event, and a startup script holds both without a setup the streamer has to repeat |
| Where it lives | A script of its own | Inside the leaderboard service | The quiz changes for its own reasons, and the service owns the history and nothing else |
| How points are stored | Leaderboard records, written through the service | Quiz's own history | The giveaway and standings then include them with no second tally |
| Star scale | Open ended, 1,000 per star | A fixed five-level table | The streamer adds levels as they go, and points follow with no setup |
| Rewards | The quiz creates its own, one per star level, and pauses them while a round is open, with the waiting line as the fallback | The streamer sets them up by hand; one reward with cost tiers; disabling the rewards | A reward has one fixed cost; creating them lets the quiz change them, so pausing always works; a paused reward stays visible |
| Hints | The streamer's hint phrases when a question has them, letters of the answer revealed over time otherwise | Letters only; written hints required on every question | Phrases let the streamer give clues without handing out the answer, and letters keep any question, including trivia from the service, playable |
| One guess | Pick-style rounds give each viewer one guess in a fixed window and pay everyone right by time | First correct answer wins, as in open rounds | Options in chat make an early correct answer luck or copying; a fixed window lets everyone pick for themselves |
| Speed | Linear, from full to half | Fixed worth | Rewards quick answers without making a late correct one worthless |
| Choosing | Weighted towards the streamer's own questions, which rotate; nothing repeats within a stream | Uniform random choice | The streamer's own questions are the point of the quiz, and rotating them keeps every one in play |
| Trivia source | Open Trivia Database plus the streamer's own | Only one of them | The service needs no setup, and the streamer's own are about the channel |
| Catching questions that need their options | Wording check always, plus an optional model on the streaming machine that falls back to it | A list of questions classified ahead of time and kept in the repository; a hosted AI service; the model only | The streamer does not want a list in the repository, nothing from the channel should leave the machine, and a model that is off or fails must not stop a round |
