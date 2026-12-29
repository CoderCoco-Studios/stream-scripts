# Stream Scripts page

The Stream Scripts page is one place in your browser for everything the plugin has a screen for. It has a bar along the top with the sections **Standings**, **Quiz**, **Practice** and **Settings**, and clicking one switches to it without reloading the page. Each section has its own address, so you can bookmark it, and your browser's Back and Forward buttons move between sections.

## Open it

Open `http://localhost:7472/integrations/stream-scripts/` in a browser on the streaming machine. `7472` is Firebot's web server port; if you changed it in Firebot's settings, use yours.

The page is served by the [leaderboard service](/leaderboard/standings-page), so it appears once that startup script is running.

On Firebot versions that let a script add its own page, the service also adds a **Stream Scripts** page to Firebot's sidebar, under a **Custom** heading (near the bottom of the sidebar, above **Management**), that shows the same page inside Firebot. Firebot shows the **Custom** heading once any script adds a page, so the heading alone does not mean this page loaded: look for **Stream Scripts** under it, and restart Firebot after installing. If your Firebot does not offer this, the address above still works. If you changed Firebot's web server port, the sidebar page still points at `7472`, so open the page in a browser instead.

## The sections

| Section | Address | What it is for |
|---|---|---|
| Standings | `/integrations/stream-scripts/` | This month's top viewers and everyone's points, see [Standings page](/leaderboard/standings-page) |
| Quiz | `/integrations/stream-scripts/quiz` | Your own questions, the quiz settings and the quiz rewards, see [Quiz page](/quiz/manage-page) |
| Practice | `/integrations/stream-scripts/practice` | A pretend stream for trying the leaderboard, `First?` and the quiz, see [Practice mode](/leaderboard/practice-mode) |
| Settings | `/integrations/stream-scripts/settings` | The `First?` reward and its Show and Hide buttons, see [Placement rewards](/leaderboard/placement-rewards) |

Only the section you have open asks for fresh data, and what you have typed into a section is still there when you come back to it. If a section cannot reach its script, the other sections keep working. The Quiz section says that the quiz is not installed or not running when the [quiz script](/quiz/) is missing.

The old addresses still work: `http://localhost:7472/integrations/leaderboard/` and `http://localhost:7472/integrations/quiz/` take you to the matching section. The [OBS overlay](/leaderboard/standings-page#show-the-top-5-in-obs) keeps its own address, `http://localhost:7472/integrations/leaderboard/overlay`, because OBS needs a page with nothing else on it.

## Who can open it

The page answers only requests from the streaming machine, at `localhost`, `127.0.0.1` or `[::1]`. Anywhere else, including another computer on your network, gets **403 Forbidden**. A change is accepted only when its `Origin` or `Referer` header names the same host and port as the request. Browsers set these headers, so a page on another site is refused; a program on the streaming machine can send them too, so this does not protect against programs you run yourself. It uses a dark theme, or a light one if your computer is set to light, and loads nothing from the internet, so it works without a connection.
