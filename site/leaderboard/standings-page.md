# Standings page

The leaderboard service is an optional Firebot startup script, `leaderboard-service.js`, that the
installer puts beside `leaderboard.js`. While Firebot runs it keeps the points history in memory,
and it serves the Stream Scripts page, whose first section shows the standings, which you can open in a browser on the streaming machine.

## The startup script

On Firebot 5.67 and later, the [installer](/install#startup-scripts) adds `leaderboard-service.js`
to Firebot's plugins when Firebot is closed. Restart Firebot after installing, and the service runs. If it does not, check that Firebot lists
`leaderboard-service.js` (under **Plugins** in later versions); if it is missing, add it yourself as below, and if it is listed but switched off, switch it on.

The page and its address appear only once the startup script is running. It is added once. Updates replace the file, and Firebot keeps it as a startup script.

## Add the startup script yourself

Do this if you use Firebot 5.66 or earlier, if the installer told you it could not add the script, for example because Firebot was
running and you would rather not close it, or if you did not use the installer (download
`leaderboard-service.js` from the latest release and put it in the profile's `scripts` folder first).

1. In Firebot's settings, open the scripts section: **Scripts > Startup Scripts** in Firebot 5.66
   and earlier, **Plugins** in later versions, where startup scripts are installed as plugins.
2. Add `leaderboard-service.js` from the profile's `scripts` folder and save.
3. Restart Firebot.

Without it, the leaderboard works as before: each run opens `points.sqlite` itself.

## Open the page

Open `http://localhost:7472/integrations/stream-scripts/` in a browser. This is the [Stream Scripts page](/app); Standings is the section it opens on, and the old address `http://localhost:7472/integrations/leaderboard/` takes you there too.

`7472` is Firebot's web server port; if you changed it in Firebot's settings, use yours.

The page shows the top three viewers as cards and everyone below as a table. Two switches along
the top choose this month or all time, and the top 5 or every viewer. The page refreshes itself
every 10 seconds without reloading. The **Settings** section of the page has the [First? reward settings](/leaderboard/placement-rewards). It uses a dark theme, or a light one if your computer is set
to light. Nothing on it is loaded from the internet, so it works without a connection.

If a refresh fails, the page keeps what it last showed and says it is out of date until the next
one works.

The page answers only a browser on the streaming machine, at `localhost`, `127.0.0.1` or `[::1]`.
Anywhere else, including another computer on your network, gets **403 Forbidden**.

The page, its top cards, the OBS overlay and the chat standings hide accounts Firebot shows with its **Known Bot** role, including bots that earned points before the script learned to skip them. While Firebot runs, the service asks Firebot about viewers it has not checked in the last day, at most 50 a minute, so a bot disappears from the page on a refresh after it has been checked. How soon depends on how many viewers are still unchecked and on how quickly Firebot answers. Their points are not deleted. If Firebot cannot check, nobody is hidden.

The table's columns add up the kinds of record:

| Column | Records |
|---|---|
| Placements | `First?` redemptions, the first, second and third place counts first |
| Chat | First chatters and the top chatter |
| Lurk | Lurk points |
| Fishing | LurkBaits catches |
| Quiz | Quiz wins |
| Streaks | Watch and sub streaks |
| Support | Subs, gifted subs, bits and raids |
| Other | Anything else; shown only when someone has such points |

## Clear the leaderboard

When you have been testing and want to start from zero, open the **Settings** section of the page and press **Clear the leaderboard…**. The page warns you and asks you to press **Yes, clear everything**. That deletes every point and placement of every viewer, and the `First?` places of the current stream start again. Known Bots stay hidden. [Practice mode](/leaderboard/practice-mode) has its own wipe and is not touched.

Before deleting, the service saves a copy of the whole history next to `points.sqlite` in the leaderboard script's data folder, named `points-before-clear-` followed by the date and time. The page tells you the name. If you clear by mistake, close Firebot and copy that file over `points.sqlite`. If the copy cannot be saved, nothing is deleted.

## Show the top 5 in OBS

Add a **Browser** source in OBS with this address:

`http://localhost:7472/integrations/leaderboard/overlay`

Set its width to 400 and its height to 420. The background is transparent, so only the top 5 of the current month shows, and it updates every 10 seconds. It shows nothing until someone has points this month. It answers OBS on the streaming machine like the standings page does.

## If an award cannot be saved

If another program has `points.sqlite` open when an award is saved, the award still counts and
shows on the page, and the service tries to save it again every 5 seconds. Each failed try is
written to Firebot's log. An award not yet saved when Firebot closes is lost.

## If the page says the leaderboard could not be read

The history failed the same checks the leaderboard script makes (see
[Data and troubleshooting](/leaderboard/data)). Firebot's log has the reason. The page tries
again every 10 seconds.
