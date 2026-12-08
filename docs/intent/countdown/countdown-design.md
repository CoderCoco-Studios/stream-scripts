---
parent: high-level-design
prefix: CD
---

# Countdown

## Context and Design Philosophy

Shows the time left before the stream starts in an OBS text source, driven entirely by Firebot.

## Scripts and effects

The start script fixes the end time and returns a counted loop. Each pass runs the tick script,
then waits one second. The tick script formats the time left and returns one Set OBS Source Text
effect. Both are Firebot custom scripts (`getScriptManifest`, `getDefaultParameters`, `run`).

Effect types and fields are taken from the Firebot 5.67.0 source.

## One countdown at a time

The looped effect list has a fixed ID. Before looping, the start script returns a Stop Effect
Execution effect aimed at that ID with bubbling on, which ends an older loop. Bubbling also ends
the older countdown's outer effect list, so effects placed after its Run Custom Script effect do
not run. Invalid parameters leave a running countdown alone.

## Decisions & Alternatives

| Decision | Chosen | Alternatives Considered | Rationale |
|----------|--------|------------------------|-----------|
| How updates repeat | Counted loop of tick and delay | Firebot timer; a loop inside one script | [inferred] A script returns its effects once per run, so Firebot has to drive the repetition |
| How time is tracked | Fixed end time | Decrementing a counter | [inferred] Slow passes do not accumulate error |
| Replacing a countdown | Stop Effect Execution on a fixed list ID | A generation counter in a custom variable; calling Firebot internals from the script | Uses a built-in effect, with no state to keep and no internal API |
| Writing to OBS | Set OBS Source Text effect | Text file read by OBS | [inferred] Uses the connected integration with no file to configure |

## Open Questions & Future Decisions

### Deferred
1. The loop count is fixed in advance and each pass takes the delay plus execution time, so zero can be reached before the last pass.
2. The tick filename is hard-coded in the start script.
3. The countdown and finished texts are not configurable.
4. Not yet run in a live Firebot with OBS, including replacing a running countdown.
5. Stopping a countdown without starting another has no script; a Stop Effect Execution effect targeting `stream-scripts-countdown` does it.
6. Countdowns for two different text sources cannot run at once.
