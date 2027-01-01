---
prefix: QZ
---

# Quiz specs

"The quiz" is the startup script `quiz.js`. "The service" is the leaderboard service. "A round" is one question from being posted to being won or timing out. "Own questions" are the questions the streamer added on the page. "A quiz reward" is a channel point reward the quiz created.

## Script and handle

- [x] **QZ-001**: The quiz shall be a Firebot startup script named `Quiz`, with no parameters.
- [x] **QZ-002**: If the service's handle is not on `globalThis` or its contract is not the one the quiz knows, then the quiz shall log that it cannot record points, without viewer names or IDs, and start no round, from the timer or a redemption.
- [x] **QZ-003**: The quiz shall keep its settings, own questions and rotation record in its Firebot script data folder, written by saving a temporary file and renaming it over the real one.
- [x] **QZ-004**: If the quiz's data file cannot be read or is not valid, then the quiz shall leave the file untouched, log the fault, and run with the default settings and no own questions until the streamer fixes it.
- [x] **QZ-069**: If the quiz's data file cannot be written, then the quiz shall log that the last change is not saved, without the file's path, and carry on with its changes in memory.

## Starting a round

- [x] **QZ-005**: While the stream is live and the quiz is on, the quiz shall start a round every 40 minutes, a time the streamer can change on the page.
- [x] **QZ-006**: If nobody has chatted in the last 5 minutes when a timed round is due, then the quiz shall start no round and try again 5 minutes later.
- [x] **QZ-007**: While a round is open, the quiz shall start no other round: a due timed round is skipped, and a redemption waits (QZ-032).
- [x] **QZ-008**: When a round starts, the quiz shall post the question, its stars and its category in chat as the bot, and shall post its multiple-choice options with it only where QZ-060, QZ-061, QZ-070 or QZ-075 say so.
- [x] **QZ-009**: If the stream is not live, then the quiz shall start no timed round and shall still start rounds from redemptions.

## Hints and time out

- [x] **QZ-010**: While an open-race round is open (a round that is not a one-guess round, QZ-075), the quiz shall post a hint every minute, a time the streamer can change on the page, until the round ends.
- [x] **QZ-011**: Where the open question has hint phrases left, the quiz shall post the next one in the order given.
- [x] **QZ-012**: Where the open question has no hint phrases left, the quiz shall post the answer with letters revealed, showing more each time, and always showing spaces and punctuation.
- [x] **QZ-013**: The quiz shall never reveal the whole answer in a letter hint.
- [x] **QZ-060**: Where the open question has multiple-choice options, the quiz shall hold them back and post them in the last hint of the round, in place of that hint's letters, so that nobody can match the first letters against them early in the round. Where the round has no hint, the quiz shall post the options right after the question.
- [x] **QZ-061**: Where the open question cannot be read without its options, such as "Which of the following is NOT a real element?" or "Which element is NOT a noble gas?", the quiz shall post the options right after the question and shall not repeat them in a hint.
- [x] **QZ-070**: Where the streamer has turned on the local AI check on the page, and the open question has multiple-choice options that QZ-061's wording check did not already call for, the quiz shall ask a model on the streaming machine whether the question cannot be read without its options, and where the model says it cannot, shall post the options right after the question as QZ-061 does.
- [x] **QZ-071**: If the model is missing, does not answer within 15 seconds, answers badly or cannot be reached, then the quiz shall log it once and open the round as if the check were off, so a failure never stops a round. While it waits for the model, the quiz may delay posting the question by up to 15 seconds; the round's time starts when the question is posted.
- [x] **QZ-072**: The quiz shall ask the model only at the address set on the page, which shall be the streaming machine itself, shall send it only the question's text, shall refuse a model that Ollama reports as run on a remote host, or that it will not describe, before sending the question (a name ending in `cloud` is refused without asking), and shall have the model unload as soon as it has answered.
- [x] **QZ-073**: The quiz shall ship with the local AI check off, and the page shall let the streamer turn it on and set the model's name and address.
- [x] **QZ-074**: Where the local AI check is on, the quiz shall ask the model to load about 2 minutes before a timed round is due, and let it stay loaded for up to 5 minutes, so that the check at the start of the round does not wait for the model to load. If that request fails, the quiz shall carry on without it.
- [x] **QZ-014**: When an open-race round has been open for 5 minutes, a time the streamer can change on the page, with no correct answer, the quiz shall post the answer in chat and close the round.

## Answers

- [x] **QZ-015**: While a round is open, the quiz shall check each chat message from a viewer who may win (QZ-018) against the answer.
- [x] **QZ-016**: In an open-race round, when both are normalised, the quiz shall count a message as correct when it equals the answer or one of the question's extra accepted answers, or differs from it by one letter in an answer of 5 to 8 letters or two letters in one of 9 or more. Normalising ignores capitals, accents and punctuation, ignores a leading "the", "a" or "an", and treats runs of spaces as one.
- [x] **QZ-017**: Where a question is marked as a quote, the quiz shall normalise only capitals and punctuation, so that spelling must match exactly.
- [x] **QZ-018**: The quiz shall not check as an answer a message from the streamer or the bot account, and a streamer, bot account, Known Bot or account in the quiz's own list of excluded usernames shall not win a round or start one by redemption. When the Known Bot check cannot finish, the account shall count as barred.
- [x] **QZ-019**: Where the answer contains a digit, is 4 letters or fewer, or the question is marked as a quote, the quiz shall count only an equal answer as correct, with no slip forgiven.

## Winning and points

- [x] **QZ-020**: When a correct answer arrives in an open-race round, the quiz shall close the round, post the winner's name and points in chat, and ignore every later message for that round.
- [x] **QZ-021**: If two correct answers arrive in the same instant in an open-race round, then the quiz shall give the win to the one Firebot delivered first.
- [x] **QZ-022**: The quiz shall set a question's worth to 1,000 points for each star, unless the streamer has set a different worth for that star level on the page.
- [x] **QZ-023**: The quiz shall award the winner of an open-race round the worth scaled by speed: all of it for an answer in the first minute, falling in a straight line to half of it at the end of the round, rounded to a whole number.
- [x] **QZ-024**: When a round is won, the quiz shall record the points through the service as one record of type `quiz`, holding the stars, the category, whether the question came from the trivia service or the streamer's own, and the seconds the answer took.
- [x] **QZ-025**: If the service cannot record the award, then the quiz shall log it without the viewer's name or ID and still announce the win.
- [x] **QZ-026**: A round open when Firebot closes shall be dropped, with nothing awarded.

## Choosing a question

- [x] **QZ-027**: When a round starts, the quiz shall choose between the streamer's own questions and the trivia service at random, in the ratio set on the page, three own to one service by default, counting only sources that have a question that fits.
- [x] **QZ-028**: Within a star level and category, the quiz shall pick the own question asked longest ago, or never asked, and shall record when each was asked in its data folder, so that every one is used once before any is used again.
- [x] **QZ-029**: The quiz shall not ask a question more than once in a stream, from either source. A stream is from the stream going live to it going offline.
- [x] **QZ-030**: When the trivia service returns a question already asked this stream, the quiz shall skip it, and shall ask the service for a fresh batch when a batch runs dry.
- [x] **QZ-031**: If every question that fits has been asked this stream, then the quiz shall post that in chat and start no round.

## Redemptions

- [x] **QZ-032**: When a quiz reward is redeemed while a round is open, the quiz shall hold the redemption in a line of at most 5, and start the first when the round closes. A sixth shall be refused with a chat message.
- [x] **QZ-033**: When a quiz reward is redeemed with no round open and a category the quiz knows, the quiz shall start a round at that reward's stars from that category.
- [x] **QZ-034**: If the category a viewer typed is not one the quiz knows, then the quiz shall post the known categories in chat and start no round.
- [x] **QZ-035**: If no question has those stars in the requested category, then the quiz shall use the nearest star level that has one and say so in chat.
- [x] **QZ-036**: If no question can be found at all, then the quiz shall say so in chat.
- [x] **QZ-037**: The quiz shall start no round for a redemption by an account barred in QZ-018, except one by the streamer (QZ-068).
- [x] **QZ-038**: The quiz shall not cancel or refund a redemption.
- [x] **QZ-064**: When a quiz reward is redeemed, the quiz shall log what it did with the redemption (started a round, held it in the line, refused the category, line full, account barred, no question found, quiz turned off), without the viewer's name, id or typed text.
- [x] **QZ-065**: When a redemption is held in the line (QZ-032), the quiz shall tell the viewer in chat that it is waiting and its place in the line.
- [x] **QZ-066**: If the trivia service's categories were not loaded when a redemption names a category, then the quiz shall try to load them before it judges the category.
- [x] **QZ-067**: The message that lists the known categories (QZ-034) shall fit in one Twitch chat message of 500 characters, shortening the list with "and more" when needed, and shall say so when the quiz knows no categories.
- [x] **QZ-068**: When the bot, a Known Bot or an excluded account redeems a quiz reward, the quiz shall say in chat that the redeem started no round. The streamer's own redeem shall start a round like a viewer's, so the streamer can test a reward, but the streamer shall still not win one (QZ-018).

## Quiz rewards

- [x] **QZ-039**: The quiz shall keep a list of quiz rewards set on the page, each with a name, a cost and the stars it buys.
- [x] **QZ-040**: When the quiz starts, or the streamer adds a quiz reward on the page, the quiz shall create each reward missing from Twitch as a reward that asks the viewer for text, and keep its ID with its settings.
- [x] **QZ-041**: When the streamer changes a quiz reward's name or cost on the page, the quiz shall update the reward in Twitch.
- [x] **QZ-042**: When the streamer removes a quiz reward on the page, identified by a key the page was given, the quiz shall delete the reward in Twitch and then forget it, and if Twitch does not delete it, keep it and say so on the page.
- [x] **QZ-043**: The quiz shall change or delete only rewards it created.
- [x] **QZ-044**: When a round opens, the quiz shall pause every quiz reward, and when it closes, unpause them.
- [x] **QZ-045**: When the quiz starts, it shall unpause every quiz reward, except that a reward synced while a round is open stays paused.
- [x] **QZ-046**: If Twitch refuses to create, update, delete or pause a reward, then the quiz shall log it once, without viewer names or IDs, and carry on.

## Questions and the trivia service

- [x] **QZ-047**: The quiz shall support own questions, each with a question, an answer, extra accepted answers, hint phrases, a category, stars as any whole number from one, and whether it is a quote.
- [x] **QZ-048**: The quiz shall fetch trivia from the Open Trivia Database, mapping easy, medium and hard to one, two and three stars, and decode what it receives.
- [x] **QZ-049**: If the trivia service cannot be reached, answers badly or is turned off on the page, then the quiz shall log it once and use own questions only.
- [x] **QZ-050**: The quiz shall send the trivia service nothing from the streamer's machine or channel.

## The page

- [x] **QZ-051**: The quiz shall serve its data and change routes on Firebot's web server under `/integrations/quiz/`, and no page of its own (WUI-026).
- [x] **QZ-052**: The quiz shall answer a request for the page, or one that changes data, only when it comes from the streaming machine itself.
- [x] **QZ-053**: The quiz shall accept a change made on the page only from a page it served, and shall reject one that carries any other origin.
- [x] **QZ-054**: The page shall let the streamer add, edit and delete own questions, with every field in QZ-047.
- [x] **QZ-055**: The page shall let the streamer set the time between rounds, the round length, the hint interval, the weight of own questions, the worth of a star level, the accounts that cannot win and the quiz rewards, and turn the trivia service and the whole quiz on or off.
- [x] **QZ-056**: The page shall show the open round and the last winners.
- [x] **QZ-057**: The quiz shall reject a change that is not valid, such as a question without an answer, an answer with no letter or digit, a star level below one or a worth that rounds to less than one, and say why on the page, with a `400` answer to the change. While its file could not be read (QZ-004), it shall reject every change.
- [x] **QZ-058**: The page shall not show viewer user IDs, and shall show a question's answer only to the streamer on the page itself, never in chat before the round ends.

## One-guess rounds

A one-guess round is a round whose options are in chat from the first moment, so a hint adds nothing and a viewer can only pick. Every other round is an open-race round, and the hints, first-answer win and speed points (QZ-010 to QZ-014, QZ-020 to QZ-023) apply to it.

- [x] **QZ-075**: The quiz shall run a round as a one-guess round when the open question is a true or false question, or has multiple-choice options that are posted with the question (QZ-060's no-hint case, QZ-061, QZ-070), and as an open-race round otherwise.
- [x] **QZ-076**: In a one-guess round, the quiz shall post the options right after the question together with how long answers are accepted, for example "Options: True / False. One guess each, answers open for 90 seconds.", post no hint, and count a viewer's first message that is one of the options, after both are normalised the way QZ-016 normalises (with no slip in spelling forgiven), as that viewer's one guess. The quiz shall ignore that viewer's later messages for the round, and shall say nothing in chat about any guess until the round closes.
- [x] **QZ-077**: In a one-guess round, the quiz shall close the round after a guess window of 90 seconds, a time the streamer can change on the page (5 to 600 seconds; a saved value outside that is brought within it), shall ignore a message that arrives after it, and shall not close the round early, whoever has guessed.
- [x] **QZ-078**: When a one-guess round closes, the quiz shall give every viewer whose guess was the answer and who may win (QZ-018) the question's worth (QZ-022) scaled by the time of that viewer's guess: all of it for a guess at the instant the question was posted, falling in a straight line to half of it at the end of the window, rounded to a whole number. It shall record each award as QZ-024 says, and post the answer and the viewers who won with their points in one message that fits in 500 characters, shortening the list with "and more" when needed.
- [x] **QZ-079**: If nobody guessed the answer in a one-guess round, then the quiz shall post the answer and that nobody got it.
- [x] **QZ-080**: The quiz shall fetch both multiple-choice and true or false questions from the trivia service, and give a true or false question the options True and False, in that order.
- [x] **QZ-081**: The page shall let the streamer set the guess window, a number of seconds from 5 to 600, and the quiz shall use the default when a data file or the practice-mode data has none.
- [x] **QZ-082**: Where a saved data file holds a guess window of 30 seconds that the streamer did not choose on the page, the quiz shall use the default window instead, so that a value written as the earlier default does not outlast a change of the default. A window the streamer saves on the page that differs from the default stays as chosen, including 30 seconds. A 30 saved before the quiz recorded choices cannot be told from the earlier default, so it is replaced too; the streamer sets 30 again on the page if they want it.

## Changes elsewhere

These belong to other segments and are listed so the cascade is visible. They get specs in those segments' files when this design's specs are approved.

- **Leaderboard (`LB`)**: `quiz` counts as points earned by playing, so it counts towards the giveaway (`PLAY_TYPES` in `giveaway.ts`).
- **Leaderboard service (`LBS`)**: The standings page lists quiz points in their own column, and the standings page takes on the same look as the quiz page.
- [x] **QZ-059**: When a round is won, the quiz shall log the points as [LOG-007](../logging/logging-specs.md) says: kind `quiz`, the points, the stars and the seconds the answer took, with no viewer name or id.
