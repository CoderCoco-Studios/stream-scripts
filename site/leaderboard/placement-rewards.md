# Placement rewards

The leaderboard service can create one channel point reward, `First?`, that only the first 10 viewers of each stream can redeem. Nobody knows their place until they redeem: the bot then tells them in chat which number they came, and they earn points for it. Nothing is paused or removed while viewers redeem, so the reward stays easy to find until the last place is taken.

It is off until you switch it on, and it needs the [leaderboard service](/leaderboard/standings-page) to be running.

## Turn it on

1. If you already made a reward on Twitch by hand with the title you will use (`First?` unless you set another `title`), delete it there. Twitch only lets the program that made a reward change it, so Firebot cannot change a reward you made by hand, and Twitch does not allow two rewards with the same title. The service logs the title of any reward it cannot change and leaves it alone. The old `First`, `Second` and `Third` rewards are not used any more: delete them on Twitch too, then import `leaderboard.firebotsetup` again and give the reward name `First?` (or your `title`) so its event records the redemptions. Importing replaces the events but does not delete rewards.
2. In the Firebot profile's `script-data/leaderboard-service/` folder, create a file named `placement-rewards.json` containing:

```json
{
  "enabled": true,
  "title": "First?",
  "cost": 100,
  "places": 10
}
```

3. Go live. The service creates the reward the first time it needs it. It limits the reward to `places` redemptions per stream and one per viewer, and redemptions complete at once.

`enabled` must be `true`. `title` is the reward's name, and must match the reward name you gave the setup (`First?` unless you changed it). `cost` is the channel points the reward costs, and `places` is how many viewers can take a place each stream. Anything missing or invalid falls back to the values above. The file is read each time the service acts, so a change applies from the next stream without restarting Firebot.

## What viewers see

| Stream | The reward |
|---|---|
| Offline | Hidden |
| Live | Open until 10 viewers have redeemed it, then sold out |

The first viewer to redeem earns 500 points, the second 300, the third 100, and the rest 50 each. The bot posts a message such as `@viewer you came number 4! +50 points`.

If a viewer redeems a second time in the same stream, Twitch refuses it and gives them their channel points back, so nobody pays for a place they cannot get. If Firebot restarts mid-stream, nothing needs rebuilding: Twitch keeps counting. If Twitch refuses a change to the reward, the service tries three times and then logs it; it is corrected at the next stream start or end.
