---
parent: high-level-design
prefix: WUI
---

# Web UI

## Context and Design Philosophy

The leaderboard service and the quiz each serve a page from Firebot's web server for the
streamer. Today each page is an HTML string assembled inside its script, with a small inline
stylesheet and a security policy that allows no script and no file from outside. That keeps the
pages safe and dependency free, but they look plain, they cannot update part of the view without
reloading all of it, and every new control is hand-built markup.

The streamer wants the pages to look much better, using a mainstream front-end stack. This design
gives the pages one shared look and one way of building them: a React interface styled with
Tailwind CSS and shadcn/ui components (which are built on Radix primitives), compiled when the
scripts are built and shipped inside the scripts themselves.

Two facts about delivery shape the design:

- A release ships only the bundled `.js` files, and the installer copies them to the Firebot
  profile. Nothing else is installed, so the interface has to travel inside the script.
- The pages are for one person on the streaming machine, which may have no internet connection
  while streaming. Nothing the page shows may be fetched from outside, not fonts, icons or code.

## The interface bundle

A shared package, `firebot/web-ui/`, holds the interface: the theme, the components, and one
React application per page. Its build produces, for each application, one JavaScript file and one
stylesheet. A script's build embeds those two files as strings, so the finished script is still a
single file with no dependency on the repository at run time.

The script answers three kinds of request under its route, each only from the streaming machine
(unchanged from the current pages):

| Request | Answer |
|---|---|
| The page address | A small HTML shell that names the script and stylesheet |
| `app.js` and `app.css` | The embedded files, with a long cache time keyed by the script's version |
| `data` | JSON, built from the same reads and rules the pages used before the interface |
| The quiz's change requests | A form `POST`, which Firebot's web server parses, answered with the new `data` as JSON, or with `400` and why |

The application fetches `data` when it opens and again on an interval, and redraws only what
changed. A failed read keeps the last good view on screen with a notice that it is out of date,
and the next successful read clears the notice.

### Security

The security policy changes from "no script" to "this script only": `default-src 'none'`,
`script-src 'self'`, `style-src 'self'`, `connect-src 'self'`, `img-src 'self' data:` and
`font-src 'self'`. No inline script is allowed, no remote host is named, and the page makes no
request to any other address. The existing checks stay: the source address and `Host` must be
this machine, and a change request is accepted only from a page this server served.

The page treats every viewer name and every quiz text as data: React escapes it when drawing, and
nothing is placed into the page as markup.

### Look

One theme, dark by default with a light option that follows the system setting, shared by every
page: a card layout, a rank list with the top three highlighted, animated rank changes, progress
and countdown rings for the quiz, and a consistent set of form controls for the quiz settings.
Typefaces and icons are bundled files. The design of each screen is settled with the streamer from
mockups before it is built.

### One build, many scripts

The interface package is built before the scripts. The CI, the release workflow and a local
`npm run build` all run its build first, so a script never embeds a stale interface. The
generated files are not committed.

## Order of work

1. The leaderboard standings page and the quiz page are being changed by the quiz work. The
   interface work starts after that lands, so the two do not rewrite the same pages.
2. The package, the theme and the serving mechanism come first, proved on the standings page.
3. The quiz page moves to it next, its form posts becoming requests from the interface.
4. The OBS overlay follows.

## The OBS overlay

The leaderboard service also serves an overlay at `overlay`, for an OBS browser source on the
streaming machine. It draws this month's top 5 on a transparent background, in a fixed dark style
whatever the system theme, and draws nothing while no one has points. It uses the same `data` and
the same checks as the standings page.

## Documentation

Each page change updates the matching setup guide in `site/` and `mintlify/`, with new
screenshots, and the READMEs. The leaderboard service and quiz designs drop their statements that
the pages are server-built and need no script, and point here instead.

## Decisions & Alternatives

| Decision | Chosen | Alternatives | Why |
|---|---|---|---|
| Interface library | React | Preact; no library | The streamer asked for React, and the component ecosystem is the main gain |
| Styling | Tailwind CSS | A component library with its own runtime styles (MUI, Mantine) | Tailwind compiles to one small stylesheet at build time with no runtime cost, and fits a strict security policy |
| Components | shadcn/ui on Radix | A packaged component kit | The components are copied into the repository and themed freely, with accessible behaviour from Radix |
| Delivery | Embedded in each script as strings | A folder of files beside the scripts; files fetched from a CDN | A release is only `.js` files, and the page must work offline |
| Security policy | Own script and stylesheet only | Keep `unsafe-inline` for script | An allow-list of one origin keeps injected markup from running |
| Updating the view | The application polls `data` | Reloading the page; a push connection | A reload loses state such as an open form, and Firebot's route API answers requests only |
| Fonts and icons | Bundled | Loaded from a font service | The page must work with no connection, and the policy names no outside host |
| Build output | Generated at build, not committed | Committed | A committed bundle goes stale and makes review noisy |
| Timing | After the quiz page work lands | In parallel | Both rewrite the same two pages |

## Open Questions & Future Decisions

### Open
1. Fonts: the pages use the system's typefaces. Bundled fonts would have to be inlined into the
   stylesheet, as Firebot's route API is only known to answer text.

### Deferred
1. Showing the pages to anyone other than the streamer.
2. Past months and a view of one viewer's history, already deferred by the leaderboard service.
