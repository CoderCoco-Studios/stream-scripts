# Placement rewards

The leaderboard service can create one channel point reward, `First?`, that only the first 10 viewers of each stream can redeem. Nobody knows their place until they redeem: the bot then tells them in chat which number they came, and they earn points for it. Nothing is paused or removed while viewers redeem, so the reward stays easy to find until the last place is taken.

It is off until you switch it on, and it needs the [leaderboard service](/leaderboard/standings-page) to be running.

## Turn it on

1. If you already made a reward on Twitch by hand with the title you will use (`First?` unless you set another `title`), delete it there. Twitch only lets the program that made a reward change it, so Firebot cannot change a reward you made by hand, and Twitch does not allow two rewards with the same title. The service logs the title of any reward it cannot change and leaves it alone. The old `First`, `Second` and `Third` rewards are not used any more: delete them on Twitch too, then import `leaderboard.firebotsetup` again and give the reward name `First?` (or your `title`) so its event records the redemptions. Importing replaces the events but does not delete rewards.
2. Open the [Stream Scripts page](/app) in your browser at `http://localhost:7472/integrations/stream-scripts/` and click **Settings**. Tick **Manage the reward**, check the title, cost and number of places, and click **Save**. The page only works on the machine Firebot runs on.
3. Go live, or, if you already are, wait a moment: saving looks at the reward straight away. The service creates the reward the first time it needs it, limits it to the number of places per stream and one per viewer, and completes redemptions at once.

`title` is the reward's name on Twitch (`First?` unless you change it). The script reads it from this file to recognise the reward, so you can rename the reward on the page without touching Firebot. If you set up the leaderboard in a version whose setup asked for the reward name, import the setup again, or delete the reward name filter in the **Leaderboard: First? reward** event, before you rename the reward. If the title you save is already used by another reward, the service keeps your reward's old title, logs that, and the leaderboard goes on recognising that old title. `cost` is the channel points the reward costs, and `places` is how many viewers can take a place each stream. Changing a value on the page changes the reward on Twitch too, and unticking **Manage the reward** hides it. The page keeps the settings in `placement-rewards.json` in the Firebot profile's `script-data/leaderboard-service/` folder, so a file you made by hand with `enabled`, `title`, `cost` and `places` shows up on the page as it is, and you can still edit the file; the service reads it each time it acts.

## What viewers see

| Stream | The reward |
|---|---|
| Offline | Hidden |
| Live | Open until 10 viewers have redeemed it, then sold out |

The first viewer to redeem earns 500 points, the second 300, the third 100, and the rest 50 each. The bot posts a message such as `@viewer you came number 4! +50 points`.

If a viewer redeems a second time in the same stream, Twitch refuses it and gives them their channel points back, so nobody pays for a place they cannot get. If Firebot restarts mid-stream, nothing needs rebuilding: Twitch keeps counting. If Twitch refuses a change to the reward, the service tries three times and then logs it; it is corrected at the next stream start or end.

## Look at the reward while offline

The reward is only on your channel while you are live. To look at it without going live, click **Show on Twitch now** under the settings, and **Hide** when you are done. Save your settings first, and switch **Manage the reward** on: showing only works for a reward the service manages. Showing uses the cost and places you saved, and creates the reward if it does not exist yet.

While it is shown, it is the real reward: any viewer can see it, and a redemption earns real points. Whether Twitch lets viewers redeem while you are offline is up to Twitch. The next time your stream goes offline the service hides the reward again, and the next time it goes online the service shows it again. To try the reward without touching Twitch at all, use [practice mode](/leaderboard/practice-mode).
