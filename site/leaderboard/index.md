# Leaderboard setup

Awards points to viewers who redeem channel point rewards for being among the first 10 to redeem `First?` in a stream, who are first to chat or chat the most, who stay in chat while you are live, who keep a
watch or sub streak going, who catch fish in LurkBaits, or who support the channel with subs, gifted subs, bits and raids, and
shows a top 5, all-time or for this month, in an OBS text source and in
chat. At the end of a month it can draw giveaway winners: the top 3 and one random viewer, from
those who chatted or redeemed channel points that month.
Requires Firebot v5; the on-screen leaderboard also needs its OBS integration connected.

## Import the setup (recommended)

`leaderboard.firebotsetup` creates the events, commands and lurk points timer for you.

1. Install the scripts with the [one-line installer](/install).
   It puts `leaderboard.js` and `leaderboard.firebotsetup` in your Firebot profile's `scripts`
   folder, answers the setup's questions and opens Firebot on it (see the
   [install guide](/install#setup-answers) for the answers). You can also
   [download the setup file](https://github.com/CoderCoco-Studios/stream-scripts/releases/latest/download/leaderboard.firebotsetup)
   on its own; `leaderboard.js` still has to be in the `scripts` folder.
2. Turn on custom scripts in Settings > Scripts.
3. In OBS, create a text source for the leaderboard (e.g. `Leaderboard`).
4. **If you made any of these events, commands or timers by hand, delete them first.** The
   import does not replace them, so a hand-made event beside the imported one awards **double
   points**.
5. In Firebot, click **Import Setup** in the window the installer opened. If it did not open, use
   **File > Firebot Setups > Import Firebot Setup...** and choose the installed file. The
   installer has already asked the setup's questions: the OBS text source name,
   the usernames to exclude from chat points, lurk points and the giveaway, the account that
   announces [LurkBaits catches](/leaderboard/fishing). If you import the downloaded file
   yourself, Firebot asks them: the text source name is filled in as `Leaderboard`, and the other two can stay empty.
6. Create a channel point reward on Twitch titled `First?`, limited to 10 redemptions per stream and one per viewer in its Twitch settings. The setup cannot create rewards, but it
   does the rest: an event runs the script on every redemption, and the script itself recognises the `First?` reward by its title, so there is nothing to paste into the rewards and no reward name to enter in Firebot. If you used an earlier version with First, Second and Third rewards, delete those rewards on Twitch and import the setup again: importing replaces the events but never deletes rewards, so the old ones would stay on Twitch with no event to record them. Optionally, the leaderboard service can
   [create the reward and manage it for you](/leaderboard/placement-rewards). If you pasted the leaderboard effect
   into a reward under an earlier version, remove it, or that reward awards twice.
7. In Firebot's trigger settings, leave **Ignore Related Gift Sub Events** **on** (the default).
8. Optional: the startup script `leaderboard-service.js` shows the standings in a browser and
   keeps awards that cannot be saved straight away. If you ran the installer, restart Firebot so it
   runs. If you did not run the installer, or it could not add the script, add it yourself: see
   [Standings page](/leaderboard/standings-page#add-the-startup-script-yourself).

| Imported | What it does |
|---|---|
| 20 events | Chat points, fishing points, stream start and end, ending the stream when you raid out, watch streaks, subs, gifts, cheers, power-ups and raids, six channel point redemption events that note who can [win the giveaway](/leaderboard/giveaway#who-can-win), and one for the `First?` reward, which awards the points for each place |
| 1 timer | Lurk points, every minute while you are live |
| `!leaderboard` | All-time top 5 in chat; refreshes OBS |
| `!monthly` | This month's top 5 in chat; leaves OBS alone |
| `!endstream` (streamer only) | Ends the stream if you miss the popup |
| `!giveaway` (streamer only) | Draws last month's winners; see [Running the giveaway](/leaderboard/giveaway#running-the-giveaway) |

Hotkeys are not included, so that importing again never replaces a key you chose. To add one, see
steps 12 and 15 under [Manual setup](/leaderboard/manual-setup).

### Importing again

To pick up a newer version of the setup, import it again and answer the questions again. The
items are updated in place, **overwriting any changes you made to them**, such as renamed command
triggers, extra effects or items you disabled. Rewards are not touched. After updating from a version that paid lurk points every 10 minutes, importing again is required: it changes the Lurk points timer to run every 60 seconds, and the old 600 second timer pays nothing. Importing again is also required after updating from a version whose setup asked for the `First?` reward's name: the event that places viewers no longer filters on a name, and an old copy that still does never runs when the name it holds differs from the reward's title, so nobody gets a place. If you would rather not import again, open the event **Leaderboard: First? reward** in Firebot and delete its reward name filter. The events sit in an event set named
**Leaderboard**, and importing again replaces that set. Do not move them out of it: an event moved
to another set or the main list is replaced by the set's copy.
