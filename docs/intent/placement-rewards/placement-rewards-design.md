---
parent: high-level-design
prefix: LBR
---

# Placement rewards

## Context and Design Philosophy

A viewer earns points for being among the first to redeem a channel point reward (see the
[leaderboard design](../leaderboard/leaderboard-design.md)). The streamer offers one reward, titled
`First?`, that is open to a fixed number of viewers each stream, by default 10. A viewer does not
know which place they will get: they redeem, and only then are told their place and what it earned.

A single reward replaces a ladder of three. There is nothing to open in turn, nothing to pause and
nothing to hide when a place is taken, so a viewer is never kept from redeeming by a reward that
has been removed or paused. The only moving parts are the reward's limits, which Twitch enforces
before a redemption happens, and the place, which is counted when the redemption arrives.

The leaderboard service already runs for as long as Firebot does, so it also looks after the
reward: it creates it, shows it while the stream is live and hides it otherwise. The reward is made
and changed through Firebot's own Twitch connection, which is the only way Twitch allows it to be
changed. A reward the streamer made by hand in Twitch cannot be changed by Firebot, so the service
never touches one.

## The reward

One reward, titled `First?`. The title is what the leaderboard's redemption event is filtered on
(the setup default is `First?`). It is created once and then kept, and it is found again by its
title among the rewards Firebot is allowed to change.

It is created with two limits and a skipped queue:

| Setting on Twitch | Value | Why |
|---|---|---|
| Limit per stream | The number of places, default 10 | Twitch marks the reward sold out when the places are taken, and the limit resets itself at the next stream |
| Limit per viewer per stream | 1 | Twitch refuses a second redemption by the same viewer in the same stream and returns their channel points, so the leaderboard never has to refuse one |
| Skip the redemption queue | On | A redemption is completed at once and nothing waits for the streamer to accept it |

When the number of places in the settings changes, the service sets the reward's limit to match the
next time it acts.

## Which place a viewer gets

The place is the viewer's order among the placements recorded in the current stream: the first
redemption is place 1, the next place 2, and so on. The stream begins when Firebot said it went
live; when it said nothing, at the start of the open stream session (the session that first-chat
points and the top chatter use); and when there is none, eight hours ago. The leaderboard script
works the place out when the redemption event arrives.

| Place | Points |
|---|---|
| 1 | 500 |
| 2 | 300 |
| 3 | 100 |
| 4 and later | 50 |

The viewer is told their place in chat when it is recorded, in one message from the bot account that
names them and the place. Nobody is told a place before they redeem, because nothing about the
reward says which place is next.

A viewer holds at most one place per stream. Twitch's limit per viewer already ensures it
for the reward the service made, and the script checks it again, so that a hand-made reward without
that limit cannot pay a viewer twice: a second redemption by a viewer who already has a place in the
stream earns nothing and is not announced. Only Twitch's limit per stream keeps the number of
places to `places`: the script does not count them, so a hand-made reward without that limit has no cap.

## When the service acts

| When | What the service does |
|---|---|
| Firebot starts, and the stream is live | Create the reward if it is missing, enable it and set its limits |
| Stream online | The same |
| Stream offline | Disable the reward |

The service learns of the stream going online or offline from the events Firebot already raises for
them and does not wait on the leaderboard script. It does not watch redemptions: the limits above
keep the reward correct on their own, including across a Firebot restart in the middle of a stream.

When Twitch refuses a change, the service tries again a few times and then logs it. A reward left
disabled or enabled by a failure is corrected at the next stream event.

## Switching it on

The streamer changes the settings in the Settings section of the Stream Scripts page, and the page keeps them
in a small file in the service's data folder, `placement-rewards.json`. The file is the storage: a
streamer who already made one by hand keeps their values, and the service reads it again each time
it acts:

| Setting | Default | Meaning |
|---|---|---|
| `enabled` | `false` | Whether the service manages the reward at all |
| `title` | `First?` | The reward's title |
| `cost` | `100` | Channel points the reward costs |
| `places` | `10` | How many viewers can take a place each stream |

With the feature off or the file missing, the service does nothing to rewards, except that switching
it off in the Settings section disables the reward at once if the service made it. A streamer who
already has a hand-made `First?` reward deletes it on Twitch once before switching it on, because
Twitch does not allow two rewards with the same title. When a reward with the configured title
exists but Firebot cannot change it, the service logs which title and does nothing else.

The First, Second and Third rewards of the earlier design are not removed by the service. The
streamer deletes them on Twitch; the setup no longer reacts to them.

## Changing the settings on the page

The Settings section of the application at `http://localhost:7472/integrations/stream-scripts/settings` has a
switch, the reward's title, its cost and the number of places. It reads the settings from the
service and saves them back through a form request, as the quiz page does for its settings. The
request is accepted only from the streaming machine and only from the page the service itself
served, so another web page cannot change the settings. A value that is not valid is refused with a
message and nothing is written.

Saving also makes the service look at the reward again at once: while live, a newly switched-on
reward is created and enabled, a changed cost, title or number of places is applied, and a switched-off
reward is disabled. Nothing waits for the next stream event or a restart. The screen says so when
Firebot does not offer channel point rewards to scripts.

After each look at the reward, the service writes the reward's resulting title to `placement-reward.json` beside the settings. The leaderboard script recognises redemptions by that title, so when a saved title is refused because another reward has it, viewers are still placed under the title the reward really has, and the service logs the difference. Until the file exists the saved title applies.

The service remembers the reward it made by its id, so a title saved several times in a row, or
saved while the reward is switched off or the stream is offline, renames that one reward each time.
Switching it on later never makes a second one. Saving switched off disables the reward the service
made even when another reward already has the new title, and leaves that title alone.

Settings the page does not offer stay in the file only as far as the file holds them: it holds just
these four values.

## Build and delivery

The reward management is part of `firebot/leaderboard/src/service.ts` and its modules, built into
`leaderboard-service.js`. Working out the place and telling the viewer belongs to the leaderboard
script (see the leaderboard design). The service uses the Twitch channel rewards API and the event
manager that Firebot gives every script.

## Decisions & Alternatives

| Decision | Chosen | Alternatives Considered | Rationale |
|----------|--------|------------------------|-----------|
| Number of rewards | One, `First?` | Three rewards opened in turn | Nothing is paused, hidden or removed, so a viewer is never unable to redeem; the service no longer follows redemptions |
| Revealing the place | Only after redeeming | Showing which place is open | The place is not known until the redemption is counted, and the surprise is the point |
| Rejecting a second redemption in a stream | Twitch's limit of one per viewer per stream | A per-stream check in the script alone | Twitch refuses it before it happens and returns the points; the script check is only a guard for rewards without the limit |
| Closing when full | Twitch's limit per stream | The service pausing or disabling the reward | Twitch does it at the moment of the last redemption, with no race |
| Where the place is counted | The leaderboard script, since the stream went live | The service | The script already records the placement |
| Number of places | A setting, default 10 | Fixed at 10 | It changes the reward's limit only; cheap to offer |
| Places after the third | 50 points each | Same as third; nothing | A redemption costs channel points, so it should pay something, and less than the podium |
| Hand-made rewards | Left alone, with a log line | Taking them over | Twitch only lets the creator change a reward |
| Where the settings are changed | The leaderboard page, saved to the file | Firebot's own plugin settings window; editing the file by hand | A change applies at once with no restart, can be checked before it is saved, and sits beside the quiz settings; Firebot's window reads a script's settings only when Firebot starts |
| Default | Off | On | An existing install may have a hand-made reward that would clash by title |

## Open Questions & Future Decisions

### Open
1. The points for places 4 and later (50 is proposed), and whether they belong in the settings file.
2. Whether a viewer is told their place in chat, or in some other way.
3. The cost of the reward, and a description shown to viewers.
