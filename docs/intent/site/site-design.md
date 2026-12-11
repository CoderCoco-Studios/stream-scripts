---
parent: high-level-design
prefix: SITE
---

# Documentation site

## Context and Design Philosophy

A streamer setting up a script follows its guide with Firebot open beside it. The site gives
each task its own short page, with a sidebar and search, so the next step is easy to find again
after switching windows.

The site is for someone installing and using the scripts. What a contributor needs (building a
script, cutting a release) stays in the READMEs.

Each guide exists once. The site holds it; a README says what the script does and links to the
guide.

## Pages

The pages are Markdown files in `site/`. The sidebar is a hand-written list in
`site/.vitepress/sidebar.mjs`, a module with no imports so that a test can read it. Every page
except the home page has exactly one sidebar entry, and every entry points at a page.

| Page | File | Holds |
|---|---|---|
| Home | `index.md` | What each script does, with links to Install and to each script |
| Install | `install.md` | The one-line install command, what it writes, turning on custom scripts |
| Leaderboard: Setup | `leaderboard/index.md` | Importing the setup file, the three rewards, importing again |
| Leaderboard: Points | `leaderboard/points.md` | What earns points, and how many |
| Leaderboard: Fishing points | `leaderboard/fishing.md` | LurkBaits setup |
| Leaderboard: Giveaway | `leaderboard/giveaway.md` | Who can win, drawing, what counts towards prizes |
| Leaderboard: Ending a stream | `leaderboard/ending-a-stream.md` | The end-of-stream popup and its fallbacks |
| Leaderboard: Manual setup | `leaderboard/manual-setup.md` | Creating the events, commands and timer by hand |
| Leaderboard: Data and troubleshooting | `leaderboard/data.md` | Points history, timing log, notes |
| Countdown | `countdown.md` | Setup and notes |

A new script gets its own page, or its own folder when one page is not enough, and an entry in
the sidebar.

## READMEs

| README | Keeps | Links to |
|---|---|---|
| `README.md` | What the repository is; cutting a release | The site's home and Install pages |
| `firebot/leaderboard/README.md` | What the script does; building it | Leaderboard: Setup |
| `firebot/countdown/README.md` | What the script does; building it | Countdown |

A README links to the published site by its full address, as the install command does for the
release download. `README.md` also says how to turn GitHub Pages on.

## Build

`site/` is an npm package of its own, like each folder under `firebot/`, with VitePress as its
only dependency. `npm run build` writes the static site to `site/.vitepress/dist`, which git
ignores. The build fails on a link to a page that does not exist.

Pages use clean addresses, without `.html`: `leaderboard/giveaway.md` is served at
`leaderboard/giveaway`.

GitHub serves a project site under `/<repository name>/`. The build reads that base path from
the `SITE_BASE` environment variable, so a fork or a renamed repository builds a working site
without an edit. The value is the path as GitHub Pages reports it, such as `/stream-scripts`;
the build adds the slashes VitePress needs at each end. Unset or empty means `/`, which is what
a local preview and a site served from the root of a domain use.

The pages are tracked files, so the generic check reads them like any other file. The built
site is made only from them.

Search uses VitePress's built-in local index, so the site calls no outside service.

## Workflows

| Workflow | Job | Token | When | Does |
|---|---|---|---|---|
| `ci.yml` | `site` | read | Pull requests, including from forks; pushes to `main` | Builds the site, so a broken link fails the pull request |
| `site.yml` | `build` | read | Pushes to `main`; started by hand | Builds the site with the base path GitHub Pages reports, and uploads it |
| `site.yml` | `deploy` | Pages write, ID token | After `build`, on `main` only | Publishes the upload to GitHub Pages |

`site.yml` builds the site itself and does not wait for `ci.yml`. A build that fails publishes
nothing, and the site stays as it was. Started by hand on another branch, the workflow builds
but does not publish.

Runs of `site.yml` share the concurrency group `pages` and are not cancelled once started, so a
publish is never cut off halfway. Of several runs waiting behind one, GitHub keeps the newest.

The repository's Pages source must be set to **GitHub Actions** once, in its settings. Until
then `build` fails where it asks GitHub Pages for the base path, and nothing is published.

The site follows `main`, while the installer installs the latest release. A page can therefore
describe something that is merged but not yet released.

## Decisions & Alternatives

| Decision | Chosen | Alternatives Considered | Rationale |
|----------|--------|------------------------|-----------|
| Generator | VitePress | MkDocs Material; Jekyll; plain Markdown on GitHub | The repository already builds with Node, so there is no second toolchain; sidebar, search and dead-link checking are built in. MkDocs adds Python. Jekyll needs plugins for search. GitHub's Markdown view has no sidebar or search across pages |
| Folder | `site/` | `docs/` | `docs/` holds the design documents, which are for contributors and are not published |
| Package | Its own `package.json` in `site/` | A dependency of the root package | The root install stays small for the script tests, and the site's dependencies update on their own, as each script's do |
| When to publish | Every push to `main` | On each release; by hand only | A corrected guide is live as soon as it merges. Publishing on release would keep the site in step with the installed scripts, but a wording fix would wait for a release |
| Base path | Read from `SITE_BASE`, set by the workflow from GitHub Pages | Written into the config | The repository name is a value of one copy of the repository; a fork has another |
| Where a guide lives | Site only, linked from the README | Guide in the README, included into the site; guide in both | One copy cannot disagree with itself. Including a README into the site ties the site's page layout to one file per script |
| Checking links between pages | VitePress's build, run in CI | A separate link checker | The build already knows every page |
| Checking README links and the sidebar | A test that compares them with the page files | Fetching the live site; generating the sidebar from the folder | The build does not read the READMEs. A test needs no network. A generated sidebar would take its order and titles from file names |
| Publishing and CI | `site.yml` builds on its own | Publishing only after `ci.yml` passes | A guide fix should not wait on, or be blocked by, the script tests; branch rules already keep failing changes off `main` |
| Search | VitePress local search | Algolia DocSearch | No account, key or outside service |

## Open Questions & Future Decisions

### Deferred
1. A custom domain. The site is served from the organisation's `github.io` address.
2. Versioned pages, one set per release, if the gap between `main` and the latest release starts
   to mislead.
3. Checking links to headings. The build checks that a linked page exists, not the heading
   within it.
