---
prefix: LBR
---

# Placement rewards specs

"The service" is the leaderboard service, the startup script `leaderboard-service.js`. "The reward" is the one channel point reward titled by the settings, `First?` by default. "Managed" means created by Firebot's Twitch connection, which is the only kind the service can change. "Places" is the number of viewers who can take a place each stream.

## Settings

- [x] **LBR-001**: The service shall read `placement-rewards.json` from its own data folder, holding `enabled`, `title` (a non-blank string), `cost` (a positive whole number) and `places` (a whole number from 1 to 1000).
- [x] **LBR-002**: While `placement-rewards.json` is missing, unreadable, or has `enabled` other than `true`, the service shall make no Twitch reward call, except that LBR-026 may disable the reward once when the settings are saved switched off.
- [x] **LBR-003**: Where a setting is missing or invalid, the service shall use its default: title `First?`, cost 100 and 10 places.
- [x] **LBR-004**: The service shall read the settings again each time it acts, so that a change applies from the next stream event, or when the settings are saved on the page, without restarting Firebot.

## The reward

- [x] **LBR-005**: When the service acts, it shall find the reward by its title among the rewards Firebot can change, and shall create it when it is missing and the stream is live.
- [x] **LBR-006**: The service shall create the reward with its configured cost, a limit of `places` redemptions per stream, a limit of one redemption per viewer per stream, and redemptions that skip the request queue.
- [x] **LBR-007**: Where a reward with the configured title exists that Firebot cannot change, the service shall log that title and shall change nothing.
- [x] **LBR-008**: When the service acts while the stream is live and the reward's limit per stream is not `places`, or its limit per viewer per stream is not one, the service shall set those limits.

## When it acts

- [x] **LBR-009**: When Firebot starts the service and the stream is live, the service shall create the reward if it is missing, enable it and set its limits as LBR-008 says.
- [x] **LBR-010**: When the Stream Online event is raised, the service shall do as LBR-009 says.
- [x] **LBR-011**: When the Stream Offline event is raised, the service shall disable the reward.
- [x] **LBR-012**: The service shall not pause the reward, and shall change it on no event other than Stream Online, Stream Offline and its own start.

## Failures

- [x] **LBR-013**: If Twitch refuses a change or does not answer, the service shall try it up to three times and then log it.
- [x] **LBR-014**: If the service cannot tell whether the stream is live, it shall make no change to the reward.
- [x] **LBR-015**: A fault while managing the reward shall not stop the service from owning the history or serving the page.

## The place a viewer gets

- [x] **LBR-016**: When a redemption of the reward is recorded for a viewer, the leaderboard script shall give it the place after the number of placements already recorded since the stream went live, record the placement with that place, and award 500 points for place 1, 300 for place 2, 100 for place 3 and 50 for each later place.
- [x] **LBR-017**: When the leaderboard script records a placement, it shall post one chat message from the bot account that names the viewer and their place.
- [x] **LBR-018**: If the viewer already has a placement since the stream went live, then the leaderboard script shall record no placement and post no message.

## Changing the settings on the page

- [x] **LBR-019**: When Firebot launches the service, it shall register a GET route and a POST route named `placement` under the prefix `leaderboard`.
- [x] **LBR-020**: When the GET route is requested, the service shall answer a JSON body holding `enabled`, `title`, `cost` and `places` as LBR-001 to LBR-003 read them, and `available`, which is true only when Firebot offers the service the channel point rewards API.
- [x] **LBR-021**: If a request to either route is not from the streaming machine as LBS-022 and LBS-023 say, or a POST does not come from the page the service served, then the service shall answer `403` and change nothing.
- [x] **LBR-022**: If a POST holds a `title` that is blank or longer than 45 characters, a `cost` that is not a whole number from 1 to 100000000, or `places` that is not a whole number from 1 to 1000, then the service shall answer `400` with a JSON `error` saying which setting, and shall write nothing.
- [x] **LBR-023**: When a POST is valid, the service shall write `enabled`, `title`, `cost` and `places` to `placement-rewards.json`, replacing the file's earlier content, and shall answer the same body as LBR-020.
- [x] **LBR-024**: If the file cannot be written, then the service shall answer `400` with a JSON `error` saying the settings could not be saved.
- [x] **LBR-025**: When a POST is saved with `enabled` true, the service shall act as LBR-009 says without waiting for a stream event.
- [x] **LBR-026**: When a POST is saved with `enabled` false, the service shall disable the reward when Firebot can change it, and shall create nothing.
- [x] **LBR-027**: When the title changes and the stream is live, the service shall rename the reward it made, whichever title it has and whether the reward is shown or switched off, and shall not create a second reward. Where another reward that Firebot can change already has the new title, the service shall leave the reward it made with its own title, shall not change the other reward, and shall log that the title is taken.
- [x] **LBR-028**: When a placement is recorded, the leaderboard script shall log it as [LOG-007](../logging/logging-specs.md) says: kind `placement`, the place and the points, with no viewer name or id.

## Recognising the reward

- [x] **LBR-029**: When the service has looked at the reward and it is made, found or changed successfully, it shall record the reward's resulting title in `placement-reward.json` in its data folder and, if that title is not the saved `title`, log it. The leaderboard script shall recognise redemptions by the recorded title, or by the saved `title` while none is recorded.
