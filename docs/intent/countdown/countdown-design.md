---
parent: high-level-design
prefix: CD
---

# Countdown

## Context and Design Philosophy

Shows the time left before the stream starts in an OBS text source, driven entirely by Firebot.

## Scripts and effects

The start script fixes the end time and returns a counted loop. Each pass runs the tick script,
then waits one second. The tick script formats the time left and returns a Set OBS Source Text
effect. At zero it also stops the loop, so no delay follows; the loop count is only an upper bound. Both are Firebot custom scripts (`getScriptManifest`, `getDefaultParameters`, `run`).

Effect types and fields are taken from the Firebot 5.67.0 source.

## Texts

The countdown text is one template with `{h}`, `{m}`, `{mm}` and `{ss}` tokens, so wording and
time format are set together. Minutes wrap at 60 only when the template shows `{h}`; unknown
tokens stay as written. The user configures both texts on the start script, which hands them to
the tick script. An empty finished text blanks the source.

## One countdown at a time

The looped effect list has a fixed ID. Before looping, the start script returns a Stop Effect
Execution effect aimed at that ID with bubbling on, which ends an older loop. The effect
list that ran the older countdown is not cancelled: effects placed after its Run Custom Script
effect run immediately, as if it had finished. In Firebot 5.67.0 the Run Custom Script effect does
not pass the stop on to its caller. Invalid parameters leave a running countdown alone.

## Decisions & Alternatives

| Decision | Chosen | Alternatives Considered | Rationale |
|----------|--------|------------------------|-----------|
| How updates repeat | Counted loop of tick and delay | Firebot timer; a loop inside one script | [inferred] A script returns its effects once per run, so Firebot has to drive the repetition |
| How time is tracked | Fixed end time | Decrementing a counter | [inferred] Slow passes do not accumulate error |
| Replacing a countdown | Stop Effect Execution on a fixed list ID | A generation counter in a custom variable; calling Firebot internals from the script | Uses a built-in effect, with no state to keep and no internal API |
| Wording and format | One template with time tokens | A prefix field plus a format choice | One field covers any wording or time layout |
| Writing to OBS | Set OBS Source Text effect | Text file read by OBS | [inferred] Uses the connected integration with no file to configure |

## Open Questions & Future Decisions

### Deferred
1. Replacing a countdown runs the older one's following effects early.
2. The tick filename is hard-coded in the start script.
3. Not yet run in a live Firebot with OBS, including replacing a running countdown.
4. Stopping a countdown without starting another has no script; a Stop Effect Execution effect targeting `stream-scripts-countdown` does it.
5. Countdowns for two different text sources cannot run at once.
