---
prefix: LBR
---

# Placement rewards specs

"The service" is the leaderboard service, the startup script `leaderboard-service.js`. "A place reward" is one of the three channel point rewards, titled by the settings for place 1, 2 and 3. "Managed" means created by Firebot's Twitch connection, which is the only kind the service can change. "Redeemed" means Twitch reports the reward out of stock, which a reward with a limit of one per stream is once it has been redeemed this stream.

## Settings

- [x] **LBR-001**: The service shall read `placement-rewards.json` from its own data folder, holding `enabled`, `titles` (three strings) and `costs` (three positive whole numbers).
- [x] **LBR-002**: While `placement-rewards.json` is missing, unreadable, or has `enabled` other than `true`, the service shall make no Twitch reward call.
- [x] **LBR-003**: Where a setting is missing or invalid, the service shall use its default: titles `First`, `Second` and `Third`, costs 100, 100 and 100.
- [x] **LBR-004**: The service shall read the settings again each time it acts, so that a change applies from the next stream or redemption without restarting Firebot.

## Creating the rewards

- [x] **LBR-005**: When the service acts, it shall find each place reward by its title among the rewards Firebot can change, and shall create each one that is missing.
- [x] **LBR-006**: The service shall create each place reward with its configured cost, a limit of one redemption per stream, and redemptions that skip the request queue.
- [x] **LBR-007**: Where a reward with a place's title exists that Firebot cannot change, the service shall log that title and shall change nothing for that place.

## Which place is open

- [x] **LBR-008**: While the stream is live, the service shall leave open the first place that is not redeemed and every place before it shall be sold out, where open is enabled and not paused.
- [x] **LBR-009**: While the stream is live, the service shall leave each place after the open one enabled and paused.
- [x] **LBR-010**: While every place is redeemed, the service shall leave all three enabled and unpaused, and Twitch's limit shall show them sold out.
- [x] **LBR-011**: While the stream is not live, the service shall leave all three place rewards disabled.
- [x] **LBR-012**: The service shall work out which places are redeemed from whether Twitch reports each reward in stock and not from anything it remembers.

## When it acts

- [x] **LBR-013**: When Firebot starts the service and the stream is live, the service shall create what is missing and set each place as LBR-008 to LBR-010 say.
- [x] **LBR-014**: When the Stream Online event is raised, the service shall create what is missing, open the first place and pause the others.
- [x] **LBR-015**: When a redemption event is raised for a place reward, the service shall set the places again as LBR-008 to LBR-010 say, counting that reward as redeemed even when Twitch does not yet report it out of stock.
- [x] **LBR-016**: When the Stream Offline event is raised, the service shall disable all three place rewards.
- [x] **LBR-017**: Where a redemption event is for a reward that is not a place reward, the service shall do nothing.

## Failures

- [x] **LBR-018**: If Twitch refuses a change or does not answer, the service shall try it up to three times and then log it, and shall not open a place that is not the first unredeemed one.
- [x] **LBR-019**: If the service cannot tell whether the stream is live, it shall make no change to the rewards.
- [x] **LBR-020**: A fault while managing the rewards shall not stop the service from owning the history or serving the page.
