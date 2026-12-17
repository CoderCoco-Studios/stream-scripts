# Manual setup

Only needed if you do not import the setup file.

1. Turn on custom scripts in Settings > Scripts.
2. Copy the built file into the scripts folder.
3. In OBS, create a text source for the leaderboard (e.g. `Leaderboard`).
4. Create three channel point rewards, for first, second and third. In each reward's Twitch
   settings, limit it to one redemption per stream; the script records every redemption Firebot
   sends it.
5. Give each reward one **Run Custom Script** effect. Pick `leaderboard.js`, set **Place** to `1`,
   `2` or `3` to match the reward, and set **Text source name** to the exact OBS text source name.
6. Create a `!leaderboard` command with the same effect and **Place** `0`. It posts the
   leaderboard in chat from the bot account and refreshes the OBS source. Leave **Text source
   name** empty to leave OBS alone.
7. In Firebot's **Events**, create one event for each Twitch event below that should award points.
   Give each the same **Run Custom Script** effect with `leaderboard.js` and the **Text source
   name**. **Place** is ignored on events.

   | Firebot event (Twitch) | Event ID |
   |---|---|
   | Sub | `sub` |
   | Sub Gifted | `subs-gifted` |
   | Community Subs Gifted | `community-subs-gifted` |
   | Cheer | `cheer` |
   | Power-up: Message Effects | `bits-powerup-message-effect` |
   | Power-up: On-Screen Celebration | `bits-powerup-celebration` |
   | Power-up: Gigantify an Emote | `bits-powerup-gigantified-emote` |
   | Incoming Raid | `raid` |
   | Watch Streak | `watch-streak` |

8. In Firebot's trigger settings, leave **Ignore Related Gift Sub Events** **on** (the default).
   With it off, each sub in a community gift is counted twice.

### Chat points

9. In **Events**, create an event for **Chat Message** (Twitch). Give it a **Run Custom Script**
   effect with `leaderboard.js`, the **Text source name**, and in **Excluded usernames** any other
   bots, separated by commas (e.g. `nightbot, streamelements`). The streamer and bot accounts
   logged in to Firebot are always excluded.
10. Create an event for **Stream Ended** (Twitch) with the same effect and **Text source name**.
    This is what asks you whether the stream is over. Create another for **Outgoing Raid
    Complete** (Twitch) with the same effect and **Text source name**. This ends the stream
    without asking when you raid another channel.
11. Create an event for **Stream Started** (Twitch) with the same effect. Twitch can take a few
    minutes to report you live; this lets the first chatters count during that time (up to 5
    minutes after the event).
12. Set up the fallback for when you miss or lose that popup. Either or both:
    - In **Hotkeys**, add a hotkey with the same effect and **End stream** on.
    - Create a command such as `!endstream` with the same effect and **End stream** on, and
      restrict it to the streamer. The script ignores it from anyone but the streamer account.

Use a separate effect for the fallback: **End stream** must stay off on the `!leaderboard` command
and the rewards.

### Monthly leaderboard

13. On any effect that shows the leaderboard, set **Leaderboard period** to **This month** to
    count only points earned in the current calendar month (your computer's time). The default,
    **All time**, counts everything, and nothing is ever deleted. For both in chat, make two
    commands, such as `!leaderboard` and `!monthly`.

Every effect that updates the same OBS text source (rewards, events, commands, hotkeys) needs the
same period, or the source switches between the two. After a new month starts, the source shows
the old month until something updates it.

### Monthly giveaway

14. Create a command such as `!giveaway`, restricted to the streamer, with a **Run Custom Script**
    effect: `leaderboard.js`, **Giveaway** set to **Last month** (or **This month**, to draw on
    the last stream of a month), and in **Excluded usernames** every account that must not win,
    such as other bots, and your moderators if they should not win. This list is read from this
    effect, not from your Chat Message event. The streamer and bot accounts can never win.
    The script ignores the command from anyone but the streamer account.
15. Optionally add a hotkey with the same effect.

### Lurk points

16. In **Timers**, create a timer with an interval of `60` seconds, **Only when live** on and no
    required chat lines. Give it a **Run Custom Script** effect with `leaderboard.js`, **Lurk
    points** on, the **Text source name**, and the same **Excluded usernames** as your Chat Message
    event.

Set **Fishing bot account** on this timer, on your Chat Message event and on your giveaway
command to the account that announces catches.

Keep **Lurk points** off everywhere else. The script awards them only from a timer or a scheduled
effect list. Each run pays viewers for the time since the script last saw them, at 5
points a minute, so leave the timer at `60` seconds: a longer interval than 2 minutes pays
nothing. A run less than 30 seconds after the last one pays nothing and changes nothing, so a
timer that fires a little early loses no time. A viewer's first minute is not paid, so the first
points come on the second run.

### Who can win the giveaway

17. In **Events**, create one event for each Twitch event below, each with a **Run Custom Script**
    effect for `leaderboard.js`, **Place** `0`, and the same **Excluded usernames** and **Fishing
    bot account** as your Chat Message event. They award nothing; they note that the viewer
    redeemed channel points, which makes them [eligible to win](/leaderboard/giveaway#who-can-win). Your Chat Message
    event from step 9 notes who chatted.

    | Firebot event (Twitch) | Event ID |
    |---|---|
    | Channel Reward Redemption | `channel-reward-redemption` |
    | Channel Reward Redemption: Send a Message in Sub-Only Mode | `channel-reward-redemption-single-message-bypass-sub-mode` |
    | Channel Reward Redemption: Highlight My Message | `channel-reward-redemption-send-highlighted-message` |
    | Channel Reward Redemption: Unlock a Random Sub Emote | `channel-reward-redemption-random-sub-emote-unlock` |
    | Channel Reward Redemption: Choose an Emote to Unlock | `channel-reward-redemption-chosen-sub-emote-unlock` |
    | Channel Reward Redemption: Modify a Single Emote | `channel-reward-redemption-chosen-modified-sub-emote-unlock` |
