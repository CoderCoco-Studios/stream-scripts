# Firebot countdown

Counts down to stream start ("Stream starts in 04:32") in an OBS text source, updating every
second, and ends on "Starting now!". Both texts can be changed. Requires Firebot v5 with its OBS integration connected.

Setup guide: [https://coder-coco.mintlify.app/stream-scripts/countdown](https://coder-coco.mintlify.app/stream-scripts/countdown) (legacy site: [https://codercoco-studios.github.io/stream-scripts/countdown](https://codercoco-studios.github.io/stream-scripts/countdown))

## Build

```bash
npm install
```

```bash
npm run build
```

Set `STREAM_SCRIPTS_VERSION` to stamp a version on the scripts, as a release does; without it they report `0.0.0-dev`.

The output is `dist/countdown-tick.js` and `dist/countdown-start.js`.

## Notes

- If you rename the tick file, update `TICK_SCRIPT` in `src/countdown-start.ts`.

## Logs

This script writes its own daily log file to `stream-scripts-logs` in the profile's `script-data` folder, and passes warnings and errors to Firebot's log. See the [troubleshooting page](../../mintlify/troubleshooting.mdx).
