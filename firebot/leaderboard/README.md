# Firebot leaderboard

Awards points to viewers who redeem channel point rewards for being first, second or third to a
stream, who are first to chat or chat the most, who stay in chat while you are live, who keep a
watch or sub streak going, who catch fish in LurkBaits, or who support the channel with subs, gifted subs, bits and raids, and
shows a top 5, all-time or for this month, in an OBS text source and in
chat. At the end of a month it can draw giveaway winners: the top 3 and one random viewer, from
those who chatted or redeemed channel points that month.
Requires Firebot v5; the on-screen leaderboard also needs its OBS integration connected.

| Earned by | Points | Awarded to |
|---|---|---|
| First place redemption | 500 | Redeemer |
| Second place redemption | 300 | Redeemer |
| Third place redemption | 100 | Redeemer |
| First, second, third viewer to chat in a stream | 500, 300, 100 | Chatter |
| Chatting the most in a stream (one message per minute counts) | 1000, when you end the stream | Chatter |
| Being in chat while you are live | 50 every 10 minutes | Everyone in chat |
| LurkBaits catch | 10 per gold the catch is worth, at most 1000 | Viewer who caught it |
| Watch streak shared by Twitch | 100 per stream in a row, at most 1000 | Viewer |
| Sub or resub | 500 | Subscriber |
| Resub that shares a sub streak | 100 per month in a row, at most 1000, on top of the 500 | Subscriber |
| Gifted sub | 250 per sub | Gifter |
| Bits (cheers and bits power-ups) | 50 per full 100 bits in one use | Cheerer |
| Raid | 20 per viewer, at most 2000 | Raider |

## Build

```bash
npm install
```

```bash
npm run build
```

The output is `dist/leaderboard.js`.

## Import the setup (recommended)

`leaderboard.firebotsetup` creates the events, commands and lurk points timer for you.

1. Install the scripts with the [one-line installer](../../README.md#install-or-update-windows).
   It puts `leaderboard.js` and `leaderboard.firebotsetup` in your Firebot profile's `scripts`
   folder, answers the setup's questions and opens Firebot on it (see the
   [README](../../README.md#install-or-update-windows) for the answers). You can also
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
   announces [LurkBaits catches](#fishing-points-lurkbaits). If you import the downloaded file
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
| 18 events | Chat points, fishing points, stream start and end, watch streaks, subs, gifts, cheers, power-ups and raids, and six channel point redemption events that note who can [win the giveaway](#who-can-win) |
| 1 timer | Lurk points, every 10 minutes while you are live |
| `!leaderboard` | All-time top 5 in chat; refreshes OBS |
| `!monthly` | This month's top 5 in chat; leaves OBS alone |
| `!endstream` (streamer only) | Ends the stream if you miss the popup |
| `!giveaway` (streamer only) | Draws last month's winners; see [Running the giveaway](#running-the-giveaway) |
| 3 preset effect lists | The effects to paste into your rewards |

Hotkeys are not included, so that importing again never replaces a key you chose. To add one, see
steps 12 and 15 under [Manual setup](#manual-setup).

### Importing again

To pick up a newer version of the setup, import it again and answer the questions again. The
items are updated in place, **overwriting any changes you made to them**, such as renamed command
triggers, extra effects or items you disabled. Rewards are not touched. Keep the imported events
on the main Events list: one moved into an event set stays there, and the import adds a second
copy that awards points again.

## Fishing points (LurkBaits)

Catches announced in chat by your bot earn points.

1. In LurkBaits, keep **Custom chat results message** **unchecked**. The script reads the default
   wording:

   ```
   @SampleViewer you caught a common Salmon weighing 10.8kg worth 11 gold! You now have 68 gold
   ```

2. Import the setup file (above). At **Which account announces your LurkBaits catches in
   chat?**, enter that account's username. Leave it empty to leave fishing points off.

That account earns no points of its own, and it can be your Firebot bot account or in
**Excluded usernames**. To change it later, import again, or edit **Fishing bot account** on the
**Leaderboard: Chat Message** event, the **Leaderboard: Lurk points** timer and the `!giveaway`
command.

> **Warning:** if the fishing bot account is the same account Firebot posts with, any command that
> repeats a viewer's text at the start of a message can be used to fake a catch. Check your
> commands, or let a separate account announce catches.

## Manual setup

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
    This is what asks you whether the stream is over.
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

16. In **Timers**, create a timer with an interval of `600` seconds, **Only when live** on and no
    required chat lines. Give it a **Run Custom Script** effect with `leaderboard.js`, **Lurk
    points** on, the **Text source name**, and the same **Excluded usernames** as your Chat Message
    event.

Set **Fishing bot account** on this timer, on your Chat Message event and on your giveaway
command to the account that announces catches.

Keep **Lurk points** off everywhere else. The script awards them only from a timer or a scheduled
effect list. Awards are meant to be 10 minutes apart, so leave the timer at `600` seconds. To allow
for a timer that fires a little early, the script accepts a run 30 seconds sooner: however often it
runs, awards are never less than 9 minutes 30 seconds apart. The first award comes 10 minutes
after the timer starts.

### Who can win the giveaway

17. In **Events**, create one event for each Twitch event below, each with a **Run Custom Script**
    effect for `leaderboard.js`, **Place** `0`, and the same **Excluded usernames** and **Fishing
    bot account** as your Chat Message event. They award nothing; they note that the viewer
    redeemed channel points, which makes them [eligible to win](#who-can-win). Your Chat Message
    event from step 9 notes who chatted.

    | Firebot event (Twitch) | Event ID |
    |---|---|
    | Channel Reward Redemption | `channel-reward-redemption` |
    | Channel Reward Redemption: Send a Message in Sub-Only Mode | `channel-reward-redemption-single-message-bypass-sub-mode` |
    | Channel Reward Redemption: Highlight My Message | `channel-reward-redemption-send-highlighted-message` |
    | Channel Reward Redemption: Unlock a Random Sub Emote | `channel-reward-redemption-random-sub-emote-unlock` |
    | Channel Reward Redemption: Choose an Emote to Unlock | `channel-reward-redemption-chosen-sub-emote-unlock` |
    | Channel Reward Redemption: Modify a Single Emote | `channel-reward-redemption-chosen-modified-sub-emote-unlock` |

## Running the giveaway

The bot announces four winners: the top 3 by points that month, and one drawn at random from
everyone else who is eligible, each with the same chance.

### Who can win

To win, in the top 3 or the random draw, a viewer needs points that month and, in the same month,
at least one of:

- a chat message, including a command such as a fishing cast, live or not;
- a channel point redemption, of one of your rewards or one of Twitch's.

This stops bots that only sit in your viewer list, collecting lurk points, from winning. They
still earn those points and show on the leaderboard.

Chat and redemptions are noted from the time the script's events are set up. For earlier days, the
script goes by what it saved then: placement redemptions, and chat that counted during a stream.

- **Practise first.** Use Firebot's test button on the command or effect. The bot posts a message
  starting `Practice only, nothing saved` (it does appear in your chat) with the current top 3 and
  how many viewers are in the random draw. No one is drawn.
- **Draw.** Type `!giveaway` or press the hotkey. The result is saved. With **Excluded
  usernames** or a **Fishing bot account** filled in, the script first looks those accounts up on
  Twitch. If that fails, takes more than 3 seconds or finds none of them, the bot says the draw
  did not happen; check the spelling of both and try again.
- **Show it again.** Run it again: the same winners are announced, with the date they were drawn.
- **Draw again.** Type `!giveaway redraw`, for example when a winner turns out to be ineligible
  (add them to **Excluded usernames** first). The random winner is picked afresh. A hotkey cannot
  redraw.

Drawing **This month** saves the result for the month even if the month is not over. End the
stream first, so that its top chatter's 1000 points are counted.

### What counts towards prizes

By default only points earned by playing count: placement redemptions, chat points, lurk points,
fishing points and watch streaks. Points from subs, sub streaks, gifted subs, bits and raids still show on the
leaderboard but do not count, so the monthly leaderboard and the giveaway can order viewers
differently. **Support points count for giveaway**
turns them on.

**Giveaway rules vary by location.** In some places, a prize draw where paying improves the chance
of winning is treated as an illegal lottery, and prizes can carry other requirements, such as
published rules, age limits or tax reporting. Twitch has its own rules for promotions too. Check
what applies to you and your viewers before running a giveaway. This script is not legal advice.

## How a stream ends

When Twitch reports your stream ended, Firebot shows **Leaderboard: is the stream over?** with
`yes` already filled in.

- **Stream is over:** click **End stream**. The viewer who chatted most gets 1000 points, the
  leaderboard updates and the bot announces the winner.
- **Stream just dropped:** click **Cancel**. Counting carries on when you are live again, and
  you are asked again the next time the stream ends.

Counts are saved as they happen, so restarting Firebot or OBS mid-stream loses nothing. If you
restart Firebot while the popup is open, or never see it, use the hotkey or command. Both end the
stream immediately, without asking.

If you never answer, and your next stream starts more than 8 hours after the last chat message,
the old stream is closed **without** the 1000 point award and the new one starts fresh. A stream
that starts sooner counts as a continuation of the old one.

Chat counts only while Twitch reports you live, or in the 5 minutes after **Stream Started**.
After you end a stream, further chat on that same broadcast earns nothing. Ending the previous
stream late, after you are live again, does not affect the new one.

If the popup does not behave:

- It is inside Firebot's window, so you will not see it while Firebot is **minimized to the
  tray**. Open Firebot to answer it.
- If another Firebot input popup (such as adding time to a countdown widget) is open at the same
  time, it can take this popup's answer, or the other way round. The stream then stays open; use
  the hotkey or command. Firebot's log says `stream not ended` when an answer was not `yes`.
- If you answer `yes` and the points cannot be saved, Firebot shows an error saying the stream
  was not ended. Fix the cause, then use the hotkey or command.

## Points history

Every award is kept in `points.sqlite`, a SQLite database in the Firebot profile's
`script-data/leaderboard/` folder, named after the script's manifest name. Installing an update
leaves it alone. SQLite is built into `leaderboard.js`, so there is nothing else to install.

Awards are in the `points` table:

| Column | Holds |
|---|---|
| `id` | Unique ID of the award |
| `user_id` | Twitch user ID |
| `user` | Display name at the time |
| `at` | Time of the award, ISO 8601, UTC |
| `points` | Points awarded |
| `type` | Kind of event: `placement`, `first-chat`, `top-chatter`, `lurk`, `fishing`, `watch-streak`, `sub`, `sub-streak`, `gift`, `bits` or `raid` |
| `data` | Details of the event, as JSON; its `type` matches the `type` column |

Table `viewer_activity` holds, for each month, the user ID of everyone who chatted or redeemed
channel points.

Table `giveaways` holds every draw: the month, when it was drawn, whether support points counted
and the winners. The newest row for a month is its result.

Tables `stream_sessions` and `stream_chatters` hold each stream and how many messages counted for
each viewer, and `stream_online` the time of the last Stream Started event. A session with `outcome` `expired` was never ended, so its top chatter
was not awarded.

To correct or remove an award, edit the database with a SQLite tool such as DB Browser for
SQLite, between redemptions. If the script cannot read the database, it reports an error and
leaves it untouched.

If the folder has no `points.sqlite` but has a `points.json` history, the next run copies every
record into a new database and renames the file to `points.json.imported`. If any of it cannot be
read, the script reports an error and leaves the file as it is.

## Timing log

Each run writes one line to Firebot's log, in the dated `.log` file in the `logs` folder of
Firebot's data folder (`%APPDATA%\Firebot\v5\logs\` on Windows). Search it for `Leaderboard:`:

```
Leaderboard: trigger=event success=true total=42ms database=39ms records=120
```

Chat messages and redemption events that change nothing are not logged.

`total` is the whole run, `database` the part spent opening, reading and writing the database,
and `records` the number of awards stored (`unknown` if the run failed before reading them). The
line holds no viewer names or IDs.

## Notes

- Simulating the Chat Message or Stream Ended event does nothing, so it cannot be used to test
  the popup.
- Only real channel reward redemptions and real Twitch events are recorded. Test runs, simulated
  events and manual triggers in Firebot just refresh the display.
- Re-running a redemption from Firebot's activity feed does not award it twice. Replaying any
  other event from the activity feed **does** award its points again.
- Firebot's test button on a giveaway effect only practises; it never saves a draw.
- A resub counts only when the viewer shares it in chat, and its streak bonus only when they
  choose to show their streak.
- A watch streak counts when Twitch announces it in chat.
- Fishing catches count whether or not you are live. If a catch is missed because the viewer could
  not be looked up, Firebot's log says `fishing catch not recorded`.
- Lurk points go to everyone Twitch lists in chat, so add other bots to **Excluded usernames**.
- Anonymous gifts award nothing.
- Refunding a redemption in Twitch does not remove its points.
- The popup, chat events and stream status check have only been tested against fakes built from
  the Firebot source.
- Effect types and fields were checked against the Firebot 5.67.0 source. The script has not
  been run in a live Firebot.
