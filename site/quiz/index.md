# Quiz

The quiz is a Firebot startup script, `quiz.js`, that posts a trivia question in chat every so often. The first viewer to answer it correctly wins leaderboard points, and the quicker the answer, the more points. Viewers can also spend channel points to trigger a question from a category they choose.

It needs the [leaderboard service](/leaderboard/standings-page), because that is where the points are recorded. Quiz points count towards the monthly [giveaway](/leaderboard/giveaway) as points earned by playing.

## Set it up

1. Run the [installer](/install#startup-scripts). On Firebot 5.67 and later it adds `quiz.js` to Firebot's plugins beside the leaderboard service. On earlier versions, add `leaderboard-service.js` and `quiz.js` yourself in Firebot's startup scripts, as for the [standings page](/leaderboard/standings-page#add-the-startup-script-yourself).
2. Restart Firebot.
3. Open `http://localhost:7472/integrations/stream-scripts/quiz` in a browser on the streaming machine. `7472` is Firebot's web server port; use yours if you changed it.
4. Optional: add your own questions and create the [quiz rewards](#quiz-rewards) on that page.

## Add the startup script yourself

Do this if you use Firebot 5.66 or earlier, if the installer told you it could not add the script, or if you did not use the installer (download `quiz.js`, and `leaderboard-service.js` if you do not have it, from the latest release and put it in the profile's `scripts` folder first). If you delete the **Quiz** plugin on purpose, the installer does not add it back.

1. In Firebot's settings, open **Scripts > Startup Scripts** in Firebot 5.66 and earlier, or **Plugins** in later versions.
2. Add `leaderboard-service.js` (unless it is already there) and `quiz.js` from the profile's `scripts` folder and save.
3. Restart Firebot.

Nothing else is needed. With no questions of your own, questions come from the free [Open Trivia Database](https://opentdb.com/).

## How a round goes

Every 40 minutes while you are live, the bot posts a question with its stars and category, for example `🧠 Trivia ★★ [Music]: Who sang Hey Jude?`. A question only comes if someone chatted in the last 5 minutes. The time between questions, the round length and the hint interval can be changed on the page; the 5 minutes of chat is fixed.

- The round stays open for 5 minutes.
- Each minute the bot posts a hint. If the question has hint phrases you wrote, it posts them in order. Otherwise it shows the answer with more letters revealed each time, such as `_ a r _ s`, and never all of them.
- Trivia from the service is multiple choice, but the bot does not post the options with the question: letters shown next to them would let viewers match the answer straight away. The options come in the last hint, without letters. A question that only makes sense with its options, such as "Which of the following is NOT a real element?", gets its options right after the question; an [optional local AI check](#optional-a-local-ai-check-for-questions-that-need-their-options) catches more of them.
- The first correct answer wins. The bot names the winner and their points, and the round closes.
- If nobody answers in time, the bot gives the answer and the round closes.

### True/false and pick-one questions

A true or false question, and a multiple-choice question whose options are posted with it, run as a **one-guess round** instead of a race:

- The bot posts the question and its options, for example `Options: True / False. One guess each, answers open for 90 seconds.`, and no hints.
- Each viewer gets one guess: the first message they send that is one of the options. Anything else they type is ignored, and so is every message after their guess. The bot says nothing about guesses until the round ends.
- The round lasts the guess window, 90 seconds unless you change it on the page, always the whole time. Then the bot gives the answer and names everyone who got it.
- Everyone who guessed right is paid. A guess at the instant the question appears earns all of the question's points, falling in a straight line to half of them at the end of the window. Copying someone else's guess in chat is slower, so it earns less.

A multiple-choice question whose options only appear in the last hint is still a race, because its hints are the point of the round. Change the guess window on the page.

Only one round is open at a time. Nothing is asked twice in one stream. If every question that fits has been asked, the bot says so and no round starts. A round that is open when Firebot closes is dropped, and nothing is awarded for it.

The streamer, the bot account, Known Bots and any usernames you list on the page can never win, and their messages are never checked as answers. The bot, Known Bots and listed usernames also cannot start a quiz by redemption, and the bot says so in chat. Your own redeem does start a round, so you can create a quiz reward and test it yourself; you still cannot win it.

## How answers are checked

Capitals, punctuation and a leading "the", "a" or "an" never matter, so `the beatles`, `Beatles` and `BEATLES!` are the same answer. A longer answer also forgives a small slip: `beetles` counts for `Beatles`. Numbers and answers of 4 letters or fewer must be spelled exactly. You can list extra accepted answers for a question.

If a question's answer is a quote, tick **The answer is a quote** and spelling has to be exact. Capitals and punctuation still do not matter.

## Points

A question is worth 1,000 points for each star, for any number of stars, so a 6-star question is worth 6,000. You can set a different worth for a star level on the page.

The winner gets all of it for an answer in the first minute. After that it falls in a straight line to half of it at the end of the round.

Each win is one `quiz` record in the points history, so it shows in the **Quiz** column of the [standings page](/leaderboard/standings-page).

## Where questions come from

- **The trivia service** (Open Trivia Database). Its easy, medium and hard questions are worth one, two and three stars. It needs the internet. If it cannot be reached, the quiz uses your own questions only. You can turn it off on the page.
- **Your own questions**, added on the page. They can have any number of stars, a category you choose, hint phrases and extra accepted answers.

When both have a question that fits, yours are three times as likely to be chosen, a ratio you can change on the page. Your own questions rotate: within a star level and category, the one asked longest ago comes next, so each is used once before any comes back, even across streams.

## Optional: a local AI check for questions that need their options

The quiz catches most questions that only make sense with their options by their wording. A small AI model running on your own computer can catch more. It is off by default, needs a download you choose to make, and nothing leaves your computer.

1. Install [Ollama](https://ollama.com) and start it. It runs quietly in the background.
2. Download a small model. In a terminal, run `ollama pull qwen3:1.7b` (about 1.4 GB). `qwen3:0.6b` is smaller (about 0.5 GB) but gets more questions wrong.
3. In the **Quiz** section of the [Stream Scripts page](/app), under **Settings**, turn on the local AI check. The model name and address are filled in already.

When a trivia question has options and its wording did not need them, the quiz asks the model whether the question makes sense without them. If it does not, the options go up right after the question. The model sees only the question's text, and it unloads as soon as it has answered, so it is not held in memory while you play. About 2 minutes before a round the quiz asks Ollama to load the model, so it is ready when the round starts; it unloads again right after the check.

The check never stops a round, but it can delay the question by up to 15 seconds while the quiz waits for the model; the round's time starts once the question is posted. If Ollama is not running, the model is not downloaded, or it takes more than 15 seconds, the quiz carries on with the wording check alone and writes one line about it in the [log](/troubleshooting). The address must be on your own computer, so the page refuses any other. Use a model that runs on your computer: names ending in `cloud` run on Ollama's servers, so the page refuses them too, and the quiz asks Ollama about the model first and does not send a question to one that runs remotely.

## Quiz rewards

A channel point reward has one fixed cost, so each star level a viewer can buy is its own reward. On the page, add a quiz reward with a name, a cost and the stars it buys, for example `Quiz` at 500 points for 1 star and `Big quiz` at 1,500 points for 3 stars. The quiz creates the rewards for you, so you do not set them up in Twitch.

A viewer redeems one and types the category they want. If the category is not one the quiz knows, the bot lists the ones it does (shortened to fit one chat message) and no round starts. If a round is already open, the bot tells the viewer their place in the line. Every redemption of a quiz reward, and what the quiz did with it, is written to the quiz's log file (see Troubleshooting), so you can check what happened afterwards. If your questions have none at that star level in that category, the bot uses the nearest star level that has one and says so.

While a round is open the quiz pauses its rewards, so nobody can redeem during a round. If someone redeems just before it pauses, they wait in a line of up to 5, and each starts when the round before it closes.

The quiz only changes rewards it made. If you delete one in Twitch, it creates it again when Firebot next starts. Refunding a redemption is up to you in Twitch.

If a reward is redeemed twice by the same viewer within about a second, Firebot may report only one of them.

## If something is wrong

| Symptom | What to check |
|---|---|
| No question ever comes | The stream must be live, someone must have chatted in the last 5 minutes, and the quiz must be on. Firebot's log says if the leaderboard service is not running |
| The page does not open | Check that `quiz.js` is listed in Firebot's plugins or startup scripts, and that Firebot was restarted |
| `quiz.json could not be read` in Firebot's log | The quiz's file in its Firebot data folder is damaged. The quiz runs on its defaults and does not overwrite it. Fix or remove the file, then restart Firebot |
| Rewards are not created or paused | Firebot's log names the refusal. The quiz carries on, and redemptions wait in the line instead |
