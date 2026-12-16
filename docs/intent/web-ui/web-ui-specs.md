---
prefix: WUI
---

# Web UI specs

"The interface" is the shared React package `firebot/web-ui/`. "A page script" is a Firebot script that serves a page: the leaderboard service and the quiz.

## Delivery

- [ ] **WUI-001**: The interface shall build to one JavaScript file and one stylesheet for each page.
- [ ] **WUI-002**: When a page script is built, the build shall embed that page's JavaScript file and stylesheet in the script, so that the script is one file with no run-time dependency on the repository.
- [ ] **WUI-003**: When the interface package is built, its build shall run before any page script's build, in a local build, in CI and in the release workflow.
- [ ] **WUI-004**: The build output of the interface shall not be committed.
- [ ] **WUI-005**: The interface shall not load any font, icon, script or style from outside the page script.

## Serving

- [ ] **WUI-006**: When a request for a page's address comes from the streaming machine, the page script shall answer with an HTML shell that names the page's script and stylesheet.
- [ ] **WUI-007**: When a request for `app.js` or `app.css` comes from the streaming machine, the page script shall answer with the embedded file.
- [ ] **WUI-008**: When a request for `data` comes from the streaming machine, the page script shall answer with JSON built by the rules the page used before the interface, so that the page agrees with OBS and chat.
- [ ] **WUI-009**: If a request comes from anywhere other than the streaming machine, then the page script shall answer 403 and nothing else (LBS-022, LBS-023).
- [ ] **WUI-010**: The page script shall answer every page, script, stylesheet and data request with a Content-Security-Policy of `default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; font-src 'self'`.
- [ ] **WUI-011**: The page script shall accept a request that changes data only from a page it served itself.

## Behaviour

- [ ] **WUI-012**: When a page is open, the interface shall fetch `data` on load and every 10 seconds, and redraw only what changed.
- [ ] **WUI-013**: If a fetch fails, then the interface shall keep the last good view and show that it is out of date, and the next successful fetch shall clear that notice.
- [ ] **WUI-014**: The interface shall draw every viewer name and quiz text as text, never as markup.
- [ ] **WUI-015**: The interface shall show the Top 5 view and the full view of the standings and let the viewer switch between them without a reload.
- [ ] **WUI-016**: The interface shall use a dark theme, and a light theme when the system setting asks for one.
- [ ] **WUI-017**: When a person changes the quiz settings on the quiz page, the interface shall send the change as a JSON request and show the saved result.
- [ ] **WUI-018**: The interface shall provide an overlay page with a transparent background, sized for an OBS browser source.
