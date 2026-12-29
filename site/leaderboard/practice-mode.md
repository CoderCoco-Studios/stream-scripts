# Practice mode

Practice mode lets you try the leaderboard, the `First?` reward and the quiz without going live. It gives the real scripts a pretend stream with made-up viewers and a pretend clock, so you can see what a change does before a real stream does it for you.

Everything in it is practice. Its points go to a list of their own, never to your standings, and nothing is sent to Twitch: the bot's messages appear in a practice chat on the page instead of in your channel.

## Open it

1. Open the [Stream Scripts page](/app) at `http://localhost:7472/integrations/stream-scripts/` on the machine Firebot runs on, and click **Practice**.
2. Click **Start practice**. You get twelve viewers named `practice_amy`, `practice_bea` and so on. Names always start with `practice_`, so they cannot be mistaken for real viewers. You can add and remove viewers.
3. Click **Start stream**. The practice stream is now live, as far as the scripts can tell.

## What you can do

| Action | What happens |
|---|---|
| Chat as a viewer | The message counts as chat for the leaderboard, and the quiz sees it as an answer |
| **Redeem First?** | The viewer takes the next place and earns 500, 300, 100, then 50 points. The bot says which place they came. A viewer who already has a place, or a reward whose places are all taken, is refused the way Twitch would refuse it |
| Tick **lurking** | The viewer counts for lurk points, and again each minute of pretend time |
| Tick **Known Bot** | The viewer earns nothing, as for a bot on a real stream |
| **+1, +5, +10, +40 min** | Moves the pretend clock forward. Lurk points and the quiz's timers play out as the time passes, so a 40 minute quiz round takes a click |
| **End stream** | Ends the practice stream the way the End stream prompt does |
| Quiz reward | Redeems a quiz reward as the viewer, once the quiz has started a stream. Open questions are answered by chatting |
| **Wipe** | Deletes the practice points. Your real standings are not touched |

The page shows the practice chat, who took each `First?` place, and the practice standings. The `First?` panel uses your real title, cost and number of places from [Settings](/leaderboard/placement-rewards). It shows how the reward would run even when it is switched off there.

The quiz appears in practice when the [quiz](/quiz/) is installed and running. Practice uses a copy of your questions and settings, so nothing you practise changes the real quiz's winners or its list of asked questions.

## What practice cannot show

Practice never talks to Twitch, so it cannot show the reward on your channel page, or how Twitch itself behaves. To look at the real `First?` reward without going live, use **Show on Twitch now** in [Settings](/leaderboard/placement-rewards#look-at-the-reward-while-offline).

Practice points stay until you click **Wipe**, even after Firebot restarts. Closing Firebot ends the pretend stream, and you start a new one when you come back.
