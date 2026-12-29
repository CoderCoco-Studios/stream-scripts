# Points

What earns points, and how many.

| Earned by | Points | Awarded to |
|---|---|---|
| Redeeming `First?` as the first, second or third viewer of a stream | 500, 300, 100 | Redeemer |
| Redeeming `First?` as the fourth to tenth viewer | 50 | Redeemer |
| First, second, third viewer to chat in a stream | 500, 300, 100 | Chatter |
| Chatting the most in a stream (one message per minute counts) | 1000, when you end the stream | Chatter |
| Being in chat while you are live | 5 per minute you are there | Everyone in chat |
| LurkBaits catch | 10 per gold the catch is worth, at most 1000 | Viewer who caught it |
| Winning a [quiz](/quiz/) question | 1,000 per star, less for a slower answer | Viewer who answered first |
| Watch streak shared by Twitch | 100 per stream in a row, at most 1000 | Viewer |
| Sub or resub | 500 | Subscriber |
| Resub that shares a sub streak | 100 per month in a row, at most 1000, on top of the 500 | Subscriber |
| Gifted sub | 250 per sub | Gifter |
| Bits (cheers and bits power-ups) | 50 per full 100 bits in one use | Cheerer |
| Raid | 20 per viewer, at most 2000 | Raider |

## Notes

- Only real channel reward redemptions and real Twitch events are recorded. Test runs, simulated
  events and manual triggers in Firebot just refresh the display.
- Re-running a redemption from Firebot's activity feed does not award it twice. Replaying any
  other event from the activity feed **does** award its points again.
- A resub counts only when the viewer shares it in chat, and its streak bonus only when they
  choose to show their streak.
- A watch streak counts when Twitch announces it in chat.
- Lurk points go to everyone Twitch lists in chat, so add other bots to **Excluded usernames**.
- Accounts Firebot shows with its **Known Bot** role earn nothing and cannot win: no chat points, lurk points, fishing points or placement, and no place in a giveaway draw. Subs, gifted subs, bits, raids and streaks still count. The script asks Firebot about each viewer once a day. A bot is skipped from the moment it has been checked, so a viewer new to the script earns nothing on the first minute anyway. Bots that are not on Firebot's list still need adding to **Excluded usernames**.
- The script checks the chat list every minute and pays each viewer for the time since it last saw them there. A viewer who leaves and comes back earns for each stay, and nothing for the time away. Their first minute in chat is not paid, and a gap of more than 2 minutes in the checks, such as a Firebot restart, counts as having left.
- The Lurk points timer must run every 60 seconds. A timer left at the old 600 seconds pays nothing, so import the setup again after updating.
- Anonymous gifts award nothing.
- Refunding a redemption in Twitch does not remove its points.
