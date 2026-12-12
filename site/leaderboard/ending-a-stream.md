# How a stream ends

When Twitch reports your stream ended, Firebot shows **Leaderboard: is the stream over?** with
two buttons. There is nothing to type.

- **Stream is over:** click **Yes, end stream**. The viewer who chatted most gets 1000 points,
  the leaderboard updates and the bot announces the winner.
- **Stream just dropped:** click **Cancel**. Counting carries on when you are live again, and
  you are asked again the next time the stream ends.

Counts are saved as they happen, so restarting Firebot or OBS mid-stream loses nothing. If you
restart Firebot while the popup is open, or never see it, use the hotkey or command. Both end the
stream immediately, without asking.

If you never answer, and your next stream starts more than 8 hours after the last chat message,
the old stream is closed **without** the 1000 point award and the new one starts fresh. A stream
that starts sooner counts as a continuation of the old one.

Chat counts only while Twitch reports you live, or in the 5 minutes after **Stream Started**.
After you end a stream, further chat on that same broadcast earns nothing. Ending the previous
stream late, after you are live again, does not affect the new one.

If the popup does not behave:

- It is inside Firebot's window, so you will not see it while Firebot is **minimized to the
  tray**. Open Firebot to answer it.
- If another Firebot input popup (such as adding time to a countdown widget) is open at the same
  time, it can take this popup's answer, or the other way round. The stream then stays open; use
  the hotkey or command. Firebot's log says `stream not ended` when that happens.
- If you click **Yes, end stream** and the points cannot be saved, Firebot shows an error saying
  the stream was not ended. Fix the cause, then use the hotkey or command.

## Raiding out

When you raid another channel, the stream ends by itself as the raid goes out: the same award,
leaderboard update and announcement, with no popup. A raid you cancel during its countdown
changes nothing. When Twitch then reports you offline, you are not asked anything.

## Notes

- Simulating the Chat Message, Stream Ended or Outgoing Raid Complete event does nothing, so it
  cannot be used to test the popup or the raid.
