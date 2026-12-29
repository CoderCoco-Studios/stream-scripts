---
prefix: LBR
---

# Placement rewards specs

"The service" is the leaderboard service, the startup script `leaderboard-service.js`. "The reward" is the one channel point reward titled by the settings, `First?` by default. "Managed" means created by Firebot's Twitch connection, which is the only kind the service can change. "Places" is the number of viewers who can take a place each stream.

## Settings

- [ ] **LBR-001**: The service shall read `placement-rewards.json` from its own data folder, holding `enabled`, `title` (a non-blank string), `cost` (a positive whole number) and `places` (a whole number from 1 to 1000).
- [ ] **LBR-002**: While `placement-rewards.json` is missing, unreadable, or has `enabled` other than `true`, the service shall make no Twitch reward call.
- [ ] **LBR-003**: Where a setting is missing or invalid, the service shall use its default: title `First?`, cost 100 and 10 places.
- [ ] **LBR-004**: The service shall read the settings again each time it acts, so that a change applies from the next stream event without restarting Firebot.

## The reward

- [ ] **LBR-005**: When the service acts, it shall find the reward by its title among the rewards Firebot can change, and shall create it when it is missing and the stream is live.
- [ ] **LBR-006**: The service shall create the reward with its configured cost, a limit of `places` redemptions per stream, a limit of one redemption per viewer per stream, and redemptions that skip the request queue.
- [ ] **LBR-007**: Where a reward with the configured title exists that Firebot cannot change, the service shall log that title and shall change nothing.
- [ ] **LBR-008**: When the service acts while the stream is live and the reward's limit per stream is not `places`, or its limit per viewer per stream is not one, the service shall set those limits.

## When it acts

- [ ] **LBR-009**: When Firebot starts the service and the stream is live, the service shall create the reward if it is missing, enable it and set its limits as LBR-008 says.
- [ ] **LBR-010**: When the Stream Online event is raised, the service shall do as LBR-009 says.
- [ ] **LBR-011**: When the Stream Offline event is raised, the service shall disable the reward.
- [ ] **LBR-012**: The service shall not pause the reward, and shall change it on no event other than Stream Online, Stream Offline and its own start.

## Failures

- [ ] **LBR-013**: If Twitch refuses a change or does not answer, the service shall try it up to three times and then log it.
- [ ] **LBR-014**: If the service cannot tell whether the stream is live, it shall make no change to the reward.
- [ ] **LBR-015**: A fault while managing the reward shall not stop the service from owning the history or serving the page.

## The place a viewer gets

- [ ] **LBR-016**: When a redemption of the reward is recorded for a viewer, the leaderboard script shall give it the place after the number of placements already recorded in the current stream session, record the placement with that place and the session ID, and award 500 points for place 1, 300 for place 2, 100 for place 3 and 50 for each later place.
- [ ] **LBR-017**: When the leaderboard script records a placement, it shall post one chat message from the bot account that names the viewer and their place.
- [ ] **LBR-018**: If the viewer already has a placement in the current stream session, then the leaderboard script shall record no placement and post no message.
