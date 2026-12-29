# Firebot leaderboard

Awards points to viewers who redeem channel point rewards for being among the first 10 to redeem `First?` in a stream, who are first to chat or chat the most, who stay in chat while you are live, who keep a
watch or sub streak going, who catch fish in LurkBaits, who win a [quiz](../quiz/README.md) question, or who support the channel with subs, gifted subs, bits and raids, and
shows a top 5, all-time or for this month, in an OBS text source and in
chat. At the end of a month it can draw giveaway winners: the top 3 and one random viewer, from
those who chatted or redeemed channel points that month.
Requires Firebot v5; the on-screen leaderboard also needs its OBS integration connected.

Setup guide: [https://coder-coco.mintlify.app/stream-scripts/leaderboard](https://coder-coco.mintlify.app/stream-scripts/leaderboard) (legacy site: [https://codercoco-studios.github.io/stream-scripts/leaderboard/](https://codercoco-studios.github.io/stream-scripts/leaderboard/))

## Build

```bash
npm install
```

```bash
npm run build
```

Set `STREAM_SCRIPTS_VERSION` to stamp a version on the scripts, as a release does; without it they report `0.0.0-dev`.

The output is `dist/leaderboard.js` and `dist/leaderboard-service.js`, the startup script behind the
[Stream Scripts page](https://coder-coco.mintlify.app/stream-scripts/app) (the standings, the quiz and the settings in one browser page; legacy site: [https://codercoco-studios.github.io/stream-scripts/app](https://codercoco-studios.github.io/stream-scripts/app)) and the
[standings page](https://coder-coco.mintlify.app/stream-scripts/leaderboard/standings-page) (legacy site: [https://codercoco-studios.github.io/stream-scripts/leaderboard/standings-page](https://codercoco-studios.github.io/stream-scripts/leaderboard/standings-page)).
On Firebot 5.67 and later the installer registers `leaderboard-service.js` as a startup script. On 5.66 and earlier, add it by hand; the page above covers that too.

The service can also create the `First?` reward, open to the first 10 viewers of each stream,; see [placement rewards](https://coder-coco.mintlify.app/stream-scripts/leaderboard/placement-rewards) (legacy site: [https://codercoco-studios.github.io/stream-scripts/leaderboard/placement-rewards](https://codercoco-studios.github.io/stream-scripts/leaderboard/placement-rewards)).

## Logs

This script writes its own daily log file to `stream-scripts-logs` in the profile's `script-data` folder, and passes warnings and errors to Firebot's log. See the [troubleshooting page](../../mintlify/troubleshooting.mdx).
