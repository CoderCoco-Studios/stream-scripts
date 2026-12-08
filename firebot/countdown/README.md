# Firebot countdown

Counts down to stream start ("Stream starts in 04:32") in an OBS text source, updating every
second, and ends on "Starting now!". Both texts can be changed. Requires Firebot v5 with its OBS integration connected.

## Build

```bash
npm install
```

```bash
npm run build
```

The output is `dist/countdown-tick.js` and `dist/countdown-start.js`.

## Firebot setup

1. Turn on custom scripts in Settings > Scripts.
2. Copy both built files into the scripts folder.
3. Create a command (e.g. `!countdown`) or preset effect list with one **Run Custom Script** effect.
4. Pick `countdown-start.js`, then set **Minutes**, **Text source name** (the exact OBS text source
   name), **Countdown text** and **Finished text**. The countdown text takes `{h}`, `{m}`, `{mm}`
   and `{ss}`; without `{h}`, minutes count past 59.

## Notes

- Firebot 5.67 reloads the script file on every run. On older v5 builds, restart Firebot after
  rebuilding or enable the clear-script-cache option.
- Only one countdown runs at a time: starting another stops the first.
- **Warning:** stopping or replacing a countdown does not cancel the effects after its Run Custom
  Script effect. They run immediately, so do not put actions such as a scene switch there if they
  must only happen at zero.
- To stop without restarting, use a
  **Stop Effect Execution** effect on the specific list `stream-scripts-countdown` with bubbling on.
- The Run Custom Script effect stays busy until the countdown finishes, so put anything that
  should happen immediately before it.
- If you rename the tick file, update `TICK_SCRIPT` in `src/countdown-start.ts`.
- Effect types and fields were checked against the Firebot 5.67.0 source. The scripts have not
  yet been run in a live Firebot with OBS.
