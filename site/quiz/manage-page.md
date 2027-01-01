# Quiz page

You manage the quiz in the **Quiz** section of the [Stream Scripts page](/app): `http://localhost:7472/integrations/stream-scripts/quiz`. The old address `http://localhost:7472/integrations/quiz/` takes you there too. `7472` is Firebot's web server port; use yours if you changed it. If the quiz is not installed or not running, the section says so.

The page answers only a browser on the streaming machine, at `localhost`, `127.0.0.1` or `[::1]`. Anywhere else gets **403 Forbidden**, and a change is accepted only from a browser page on the same address, as the [Stream Scripts page](/app#who-can-open-it) explains.

The page refreshes its round and winners every 10 seconds without reloading, and a change you save shows straight away. If a change is refused, a notice at the top says why. It uses a dark theme, or a light one if your computer is set to light, and loads nothing from the internet.

## What is on it

| Section | What you do there |
|---|---|
| Right now | See the open round, including its answer, and the last 10 winners |
| Add a question | Add a question with its answer, extra accepted answers, hint phrases, category and stars |
| Your questions | See, edit and delete the questions you added |
| Settings | Turn the quiz and the trivia service on or off, and set the times and weights |
| Quiz rewards | Create and remove the channel point rewards viewers redeem |

## Adding a question

| Field | Meaning |
|---|---|
| Question | What the bot posts |
| Answer | The answer viewers must give |
| Other accepted answers | One per line; each counts as correct too |
| Hint phrases | One per line, posted in order, one a minute. When they run out, or there are none, the bot reveals letters of the answer instead |
| Category | Free text. Viewers type it, or part of it, when they redeem a reward |
| Stars | Any whole number from 1. Six stars is worth 6,000 points unless you set a worth for it |
| The answer is a quote | Spelling has to be exact |

The page refuses a question with no text, no answer or no category, or with stars below 1, and says why.

## Settings

| Setting | Default | Meaning |
|---|---|---|
| The quiz is on | On | Off, no timed round starts and redemptions are ignored |
| Use the trivia service | On | Questions from the Open Trivia Database as well as your own |
| Local AI check | Off | Asks a small model on this computer which trivia questions need their options posted. See [the setup](/quiz/#optional-a-local-ai-check-for-questions-that-need-their-options). With it on, the model name (default `qwen3:1.7b`) and the Ollama address (default `http://127.0.0.1:11434`) can be set; the address must be on this computer |
| Minutes between questions | 40 | Between the start of one timed round and the next |
| Round length in minutes | 5 | How long a round stays open |
| Minutes between hints | 1 | How often the bot posts a hint |
| Seconds to guess | 30 | How long a true/false or pick-one round lasts, from 5 to 600. See [one-guess rounds](/quiz/#true-false-and-pick-one-questions) |
| Your questions are this many times as likely | 3 | When both sources have a question that fits |
| Worth of a star level | 1,000 for each star | One `stars=points` pair per line, such as `3=2500` |
| Accounts that cannot win or start a quiz | None | Usernames, separated by commas. The streamer, the bot account and Known Bots are always barred |

## Quiz rewards

Enter a name, a cost in channel points and the stars it buys, then **Create reward**. The quiz creates it in Twitch, asking the viewer for text, which is the category. **Remove** deletes it in Twitch. The quiz pauses every quiz reward while a round is open and unpauses them afterwards.
