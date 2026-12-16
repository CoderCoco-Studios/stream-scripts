---
parent: high-level-design
prefix: LBR
---

# Placement rewards

## Context and Design Philosophy

A viewer earns points for being first, second or third to redeem a channel point reward (see the
[leaderboard design](../leaderboard/leaderboard-design.md)). Today the streamer creates the three
rewards on Twitch by hand, and nothing stops a viewer redeeming Second before First has been
taken, which makes the place meaningless.

The leaderboard service already runs for as long as Firebot does, so it also looks after the
three rewards: it creates them, offers only the next place that is open, and closes all three
when the stream is not live. A viewer sees First as redeemable and Second and Third as paused,
so they can see what is coming and cannot take a place out of turn.

The rewards are made and changed through Firebot's own Twitch connection, which is the only way
Twitch allows them to be changed. A reward the streamer made by hand in Twitch cannot be changed
by Firebot, so the service never touches one.

## Which rewards

Three rewards, named First, Second and Third. The name is the reward's title on Twitch and is
what the leaderboard's reward events are filtered on, so the names are those events' reward name
answers (the setup defaults are `First`, `Second` and `Third`).

Each reward is created once and then kept. The service creates a reward that is missing, and finds
an existing one by its title among the rewards Firebot is allowed to change. Each is created with
a limit of one redemption per stream, so a place can never be taken twice in a stream and the
limit resets itself at the next stream. Each skips the redemption queue, so a redemption is
completed at once and nothing waits for the streamer to accept it.

## Which place is open

| Stream state | First | Second | Third |
|---|---|---|---|
| Offline | Disabled | Disabled | Disabled |
| Live, nothing redeemed | Open | Paused | Paused |
| Live, First redeemed | Sold out | Open | Paused |
| Live, First and Second redeemed | Sold out | Sold out | Open |
| Live, all redeemed | Sold out | Sold out | Sold out |

Open is enabled and not paused. Paused is enabled and paused, so viewers see it greyed out.
Disabled hides the reward. Sold out is the state Twitch gives a reward that has reached its limit
of one redemption per stream.

The service works the state out from Twitch, not from memory. A reward that has reached its limit
of one per stream is out of stock, which says that its place is taken, and the first place still
in stock is the open one. When a redemption event arrives, the service counts that event's reward
as taken even if Twitch has not yet marked it out of stock. When Firebot restarts in the middle of
a stream, the service therefore opens the right place again.

## When it acts

| When | What the service does |
|---|---|
| Firebot starts, and the stream is live | Create missing rewards, then set each place's state from whether it is in stock |
| Stream online | Create missing rewards, then open First and pause the others |
| A redemption of one of the three rewards | Open the place after it, if that place has not been redeemed |
| Stream offline | Disable all three |

The service learns of a stream going online or offline and of a redemption from the events
Firebot already raises for them, and does not wait on the leaderboard script.

Two viewers redeeming the same place at the same moment is settled by Twitch's limit of one per
stream: it accepts one and refuses the other, and the refused viewer's points are returned. A
place is opened only after the one before it has been redeemed, so no one can reach Second ahead
of First.

When Twitch refuses a change, the service tries again a few times and then logs it. A place left
paused after a failure opens at the next redemption event or the next stream. It is never opened
early.

## Switching it on

The service has no parameters, so the feature is controlled by a small settings file in the
service's data folder, `placement-rewards.json`:

| Setting | Default | Meaning |
|---|---|---|
| `enabled` | `false` | Whether the service manages the rewards at all |
| `titles` | `First`, `Second`, `Third` | The three reward titles |
| `costs` | `100`, `100`, `100` | Channel points each reward costs |

With the feature off or the file missing, the service does nothing to rewards. A streamer who
already has hand-made First, Second and Third rewards deletes them on Twitch once before
switching it on, because Twitch does not allow two rewards with the same title. When a reward
with a configured title exists but Firebot cannot change it, the service logs which title and does
nothing else.

## Build and delivery

The code is part of `firebot/leaderboard/src/service.ts` and its modules, built into
`leaderboard-service.js`. It uses the Twitch channel rewards API and the event manager that
Firebot gives every script.

## Decisions & Alternatives

| Decision | Chosen | Alternatives Considered | Rationale |
|----------|--------|------------------------|-----------|
| Hide taken places by | Keeping each reward and pausing it until its turn | Deleting each reward when redeemed and creating all three each stream | Viewers see what is coming, nothing is lost between a delete and a create, and the state can be rebuilt from Twitch after a restart |
| Out-of-order and double redemption | Twitch's limit of one per stream, and opening a place only after the one before | Checking and refunding in the script | Twitch enforces it before the redemption happens, so there is no race for the script to lose |
| Where it runs | The leaderboard service | The leaderboard script | Firebot loads the script afresh for each event, so it cannot hold a reward's state between events or retry |
| State comes from | Whether Twitch reports each reward in stock | The service's own memory | A restart mid-stream must open the right place |
| Hand-made rewards | Left alone, with a log line | Taking them over | Twitch only lets the creator change a reward |
| Default | Off | On | An existing install has hand-made rewards that would clash by title |

## Open Questions & Future Decisions

### Open
1. Whether the switch, titles and costs belong in a settings file, or somewhere in Firebot.
2. Whether the rewards should be on by default for a new install.
3. The cost of each place, and a description shown to viewers.
