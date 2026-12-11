# How a stream ends

When Twitch reports your stream ended, Firebot shows **Leaderboard: is the stream over?** with
`yes` already filled in.

- **Stream is over:** click **End stream**. The viewer who chatted most gets 1000 points, the
  leaderboard updates and the bot announces the winner.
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
  the hotkey or command. Firebot's log says `stream not ended` when an answer was not `yes`.
- If you answer `yes` and the points cannot be saved, Firebot shows an error saying the stream
  was not ended. Fix the cause, then use the hotkey or command.

## Notes

- Simulating the Chat Message or Stream Ended event does nothing, so it cannot be used to test
  the popup.
