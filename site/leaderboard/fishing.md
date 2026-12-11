# Fishing points (LurkBaits)

Catches announced in chat by your bot earn points.

1. In LurkBaits, keep **Custom chat results message** **unchecked**. The script reads the default
   wording:

   ```
   @SampleViewer you caught a common Salmon weighing 10.8kg worth 11 gold! You now have 68 gold
   ```

2. Import the [setup file](/leaderboard/). At **Which account announces your LurkBaits catches in
   chat?**, enter that account's username. Leave it empty to leave fishing points off.

That account earns no points of its own, and it can be your Firebot bot account or in
**Excluded usernames**. To change it later, import again, or edit **Fishing bot account** on the
**Leaderboard: Chat Message** event, the **Leaderboard: Lurk points** timer and the `!giveaway`
command.

::: warning
If the fishing bot account is the same account Firebot posts with, any command that
repeats a viewer's text at the start of a message can be used to fake a catch. Check your
commands, or let a separate account announce catches.
:::

## Notes

- Fishing catches count whether or not you are live. If a catch is missed because the viewer could
  not be looked up, Firebot's log says `fishing catch not recorded`.
