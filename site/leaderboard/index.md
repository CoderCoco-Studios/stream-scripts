# Leaderboard setup

Awards points to viewers who redeem channel point rewards for being first, second or third to a
stream, who are first to chat or chat the most, who stay in chat while you are live, who keep a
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
   installer has already answered the setup's three questions: the OBS text source name,
   the usernames to exclude from chat points, lurk points and the giveaway, and the account that
   announces [LurkBaits catches](/leaderboard/fishing). If you import the downloaded file
   yourself, Firebot asks them: the text source name is filled in as `Leaderboard`, and the other
   two can stay empty.
6. Create three channel point rewards, for first, second and third, and limit each to one
   redemption per stream in its Twitch settings. Setups cannot create rewards, so add the effect
   to each one (skip a reward that already has it):
   1. In **Preset Effect Lists**, open **Leaderboard: First place reward (copy into reward)**.
   2. Choose **Copy all effects** from the effect list's menu.
   3. Open your first place reward, choose **Paste effects** and save.
   4. Repeat for second and third.

   Paste the effect itself. A **Run Effect List** effect pointing at the preset list records
   nothing.
7. In Firebot's trigger settings, leave **Ignore Related Gift Sub Events** **on** (the default).

| Imported | What it does |
|---|---|
| 18 events | Chat points, fishing points, stream start and end, watch streaks, subs, gifts, cheers, power-ups and raids, and six channel point redemption events that note who can [win the giveaway](/leaderboard/giveaway#who-can-win) |
| 1 timer | Lurk points, every 10 minutes while you are live |
| `!leaderboard` | All-time top 5 in chat; refreshes OBS |
| `!monthly` | This month's top 5 in chat; leaves OBS alone |
| `!endstream` (streamer only) | Ends the stream if you miss the popup |
| `!giveaway` (streamer only) | Draws last month's winners; see [Running the giveaway](/leaderboard/giveaway#running-the-giveaway) |
| 3 preset effect lists | The effects to paste into your rewards |

Hotkeys are not included, so that importing again never replaces a key you chose. To add one, see
steps 12 and 15 under [Manual setup](/leaderboard/manual-setup).

### Importing again

To pick up a newer version of the setup, import it again and answer the questions again. The
items are updated in place, **overwriting any changes you made to them**, such as renamed command
triggers, extra effects or items you disabled. Rewards are not touched. The events sit in an event set named
**Leaderboard**, and importing again replaces that set. Do not move them out of it: an event moved
to another set or the main list is replaced by the set's copy.
