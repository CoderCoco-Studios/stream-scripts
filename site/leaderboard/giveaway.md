# Giveaway

## Running the giveaway

The bot announces four winners: the top 3 by points that month, and one drawn at random from
everyone else who is eligible, each with the same chance.

### Who can win

To win, in the top 3 or the random draw, a viewer needs points that month and, in the same month,
at least one of:

- a chat message, including a command such as a fishing cast, live or not;
- a channel point redemption, of one of your rewards or one of Twitch's.

This stops bots that only sit in your viewer list, collecting lurk points, from winning. Bots
that are not Known Bots in Firebot still earn those points and show on the leaderboard. Known
Bots earn nothing and are left out of every draw. If Firebot cannot check which viewers are known
bots, the draw does not happen and the bot says so; try again in a moment.

Chat and redemptions are noted from the time the script's events are set up. For earlier days, the
script goes by what it saved then: placement redemptions, and chat that counted during a stream.

- **Practise first.** Use Firebot's test button on the command or effect. The bot posts a message
  starting `Practice only, nothing saved` (it does appear in your chat) with the current top 3 and
  how many viewers are in the random draw. No one is drawn.
- **Draw.** Type `!giveaway` or press the hotkey. The result is saved. With **Excluded
  usernames** or a **Fishing bot account** filled in, the script first looks those accounts up on
  Twitch. If that fails, takes more than 3 seconds or finds none of them, the bot says the draw
  did not happen; check the spelling of both and try again. The draw goes ahead as
  long as Twitch finds at least one of them, and a misspelled name is then not excluded, so
  check every name yourself.
- **Show it again.** Run it again: the same winners are announced, with the date they were drawn.
- **Draw again.** Type `!giveaway redraw`, for example when a winner turns out to be ineligible
  (add them to **Excluded usernames** on the `!giveaway` command first). The random winner is picked afresh and the top 3 is worked out again, so check all four winners. It redraws the
  month chosen in the command's **Giveaway** setting, which is **Last month** on the imported
  command, so a **This month** draw made with a hotkey needs a command set to **This month**. A
  hotkey cannot redraw.

Drawing **This month** saves the result for the month even if the month is not over. End the
stream first, so that its top chatter's 1000 points are counted.

### What counts towards prizes

By default only points earned by playing count: placement redemptions, chat points, lurk points,
fishing points, [quiz](/quiz/) points and watch streaks. Points from subs, sub streaks, gifted subs, bits and raids still show on the
leaderboard but do not count, so the monthly leaderboard and the giveaway can order viewers
differently. **Support points count for giveaway**
turns them on.

**Giveaway rules vary by location.** In some places, a prize draw where paying improves the chance
of winning is treated as an illegal lottery, and prizes can carry other requirements, such as
published rules, age limits or tax reporting. Twitch has its own rules for promotions too. Check
what applies to you and your viewers before running a giveaway. This script is not legal advice.

## Notes

- Firebot's test button on a giveaway effect only practises; it never saves a draw.
