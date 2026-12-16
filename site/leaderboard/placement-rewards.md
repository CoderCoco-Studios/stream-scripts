# Placement rewards

The leaderboard service can create your first, second and third place rewards and open them one at a time. While you are live, only the next place is redeemable: First is open, Second and Third show as paused until the place before has been taken, so nobody can redeem second before first. When you go offline all three are hidden.

It is off until you switch it on, and it needs the [leaderboard service](/leaderboard/standings-page) to be running.

## Turn it on

1. If you already made rewards called `First`, `Second` and `Third` on Twitch by hand, delete them there. Twitch only lets the program that made a reward change it, so Firebot cannot change a reward you made by hand, and Twitch does not allow two rewards with the same title. The service logs the title of any reward it cannot change and leaves it alone.
2. In the Firebot profile's `script-data/leaderboard-service/` folder, create a file named `placement-rewards.json` containing:

```json
{
  "enabled": true,
  "titles": ["First", "Second", "Third"],
  "costs": [100, 100, 100]
}
```

3. Go live. The service creates the three rewards the first time it needs them, with a limit of one redemption per stream and redemptions that complete at once.

`enabled` must be `true`. `titles` are the three reward names, and must match the reward names you gave the setup's first, second and third place events (`First`, `Second` and `Third` unless you changed them). `costs` are the channel points each place costs. Anything missing or invalid falls back to the values above. The file is read each time the service acts, so a change applies from the next stream without restarting Firebot.

## What viewers see

| Stream | First | Second | Third |
|---|---|---|---|
| Offline | Hidden | Hidden | Hidden |
| Live, nothing redeemed | Open | Paused | Paused |
| Live, First redeemed | Sold out | Open | Paused |
| Live, First and Second redeemed | Sold out | Sold out | Open |

If Firebot restarts mid-stream, the service works out which places are taken from Twitch and opens the right one. If two viewers redeem the same place at the same moment, Twitch's limit of one per stream accepts one and gives the other their points back. If Twitch refuses a change, the service tries three times and then logs it; a place left paused opens at the next redemption or the next stream.
