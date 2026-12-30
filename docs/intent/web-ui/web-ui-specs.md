---
prefix: WUI
---

# Web UI specs

"The interface" is the shared React package `web-ui/`. "The application" is the streamer's React application, hosted by the leaderboard service, and "a page script" is a Firebot script that serves a page. The quiz script serves only data and change routes.

## Delivery

- [x] **WUI-001**: The interface shall build to one JavaScript file and one stylesheet for the application and for the overlay.
- [x] **WUI-002**: When a page script is built, the build shall embed the JavaScript file and stylesheet of each page it serves in the script, so that the script is one file with no run-time dependency on the repository.
- [x] **WUI-003**: When the interface package is built, its build shall run before any page script's build, in a local build, in CI and in the release workflow.
- [x] **WUI-004**: The build output of the interface shall not be committed.
- [x] **WUI-005**: The interface shall not load any font, icon, script or style from outside the page script.

## Serving

- [x] **WUI-006**: When a request for a page's address comes from the streaming machine, the page script shall answer with an HTML shell that names the page's script and stylesheet.
- [x] **WUI-007**: When a request for `app.js` or `app.css` comes from the streaming machine, the page script shall answer with the embedded file, which a browser may keep for a released build, named by its version, and shall not keep for an unreleased one.
- [x] **WUI-008**: When a request for `data` comes from the streaming machine, the page script shall answer with JSON built by the rules the page used before the interface, so that the page agrees with OBS and chat.
- [x] **WUI-009**: If a request comes from anywhere other than the streaming machine, then the page script shall answer 403 and nothing else (LBS-022, LBS-023).
- [x] **WUI-010**: The page script shall answer every page, script, stylesheet and data request with a Content-Security-Policy of `default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; font-src 'self'`.
- [x] **WUI-011**: The page script shall accept a request that changes data only from a page it served itself.

## One application

- [x] **WUI-021**: The application shall show a navigation with the sections Standings, Quiz, Practice and Settings, mark the open one, and switch between them without reloading the page.
- [x] **WUI-022**: The application shall name the open section in the path of its address (`/`, `/quiz`, `/practice`, `/settings` below the application's address), change the path with the browser's history so that Back and Forward move between sections, open the section a path names, and open Standings for an unknown path.
- [x] **WUI-023**: When a person leaves a section and returns to it without reloading, the application shall keep what they had typed there.
- [x] **WUI-024**: While a section is open, the application shall fetch only that section's data.
- [x] **WUI-025**: The leaderboard service shall serve the application at `/integrations/stream-scripts/`, and shall answer a request for its own former page address with a redirect to the application's Standings section, and the Standings, Quiz, Practice and Settings sections shall use the routes of the script that owns their data, on the same origin.
- [x] **WUI-026**: When a request for the quiz script's page address comes from the streaming machine, the quiz script shall answer with a redirect to the application's `/quiz` section, and shall serve no page, script or stylesheet of its own.
- [x] **WUI-027**: If the quiz script's data route does not answer, then the Quiz section shall say that the quiz is not installed or not running, and the other sections shall keep working.
- [x] **WUI-028**: The overlay shall keep its own address, page and bundle, outside the application.
- [x] **WUI-029**: When a request comes from the streaming machine for any path below the application's address that is not a file, `data` or a change route, the leaderboard service shall answer with the application's HTML shell, so that every section can be opened directly by its address.
- [x] **WUI-030**: When the leaderboard service starts and Firebot offers user-interface extensions to scripts, the service shall register one sidebar page, Stream Scripts, that shows the application's address, and when Firebot does not, the service shall carry on without it.

## Behaviour

- [ ] **WUI-012**: When a page is open, the interface shall fetch `data` on load and every 10 seconds, and redraw only what changed.
- [ ] **WUI-013**: If a fetch fails, then the interface shall keep the last good view and show that it is out of date, and the next successful fetch shall clear that notice.
- [ ] **WUI-014**: The interface shall draw every viewer name and quiz text as text, never as markup.
- [ ] **WUI-015**: The Standings section shall show the Top 5 view and the full view of the standings and let the viewer switch between them without a reload.
- [ ] **WUI-016**: The interface shall use a dark theme, and a light theme when the system setting asks for one.
- [ ] **WUI-017**: When a person changes the quiz settings in the Quiz section, the interface shall send the change to the page script as a form request and show the data it answers with.
- [x] **WUI-019**: The application's Settings section shall show the placement reward's switch, title, cost and number of places as the `placement` route answers them, and shall say so when the answer's `available` is false.
- [x] **WUI-020**: When a person saves the Settings section, the interface shall send the four values to the `placement` route as a form request, show the saved values when it succeeds, and show the `error` it answers with, keeping what the person typed, when it is refused.
- [x] **WUI-018**: The interface shall provide an overlay page with a transparent background, sized for an OBS browser source.

## Polish and clearing

- [x] **WUI-031**: The Standings table shall keep the same space after its last column as before its first, and shall give the 1st, 2nd and 3rd columns equal widths, so that its right-hand columns line up in the header and in every row.
- [x] **WUI-032**: Every tab and button that can be pressed shall show a pointer cursor, and a disabled one shall show a not-allowed cursor.
- [x] **WUI-033**: The Settings section shall offer a Clear the leaderboard control that first asks for confirmation, saying that every point and placement is deleted, that a copy is saved first, and that practice mode is not touched, and shall send nothing to `clear` until the person confirms.
- [x] **WUI-034**: When the `clear` route answers, the interface shall tell the person how many records were removed and where the copy was saved, or show the error it answers with.

