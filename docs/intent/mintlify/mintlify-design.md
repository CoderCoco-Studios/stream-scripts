---
parent: high-level-design
prefix: MINT
---

# Mintlify docs

## Context and Design Philosophy

The CoderCoco Studios docs site (`codercoco-studios/docs`) gathers several repositories into one Mintlify site at `https://coder-coco.mintlify.app`. Each repository is a product in the site's product switcher, with its own tabs and sidebar. This repository is the **Stream scripts** product, served under `https://coder-coco.mintlify.app/stream-scripts/`.

The parent site owns everything site-wide: theme, name, colours, logo, navbar and footer. This repository owns only its pages and its navigation, so that a change here cannot restyle the other products.

The pages hold the same guides as the documentation site in `site/`, for the same reader: a streamer installing and using the scripts. What a contributor needs stays in the READMEs.

## Pages

The pages are MDX files in `mintlify/`, one per guide, each with a `title` and a `description` in its frontmatter.

| Page | File |
|---|---|
| Overview | `index.mdx` |
| Install | `install.mdx` |
| Leaderboard: Setup | `leaderboard/index.mdx` |
| Leaderboard: Points | `leaderboard/points.mdx` |
| Leaderboard: Fishing points | `leaderboard/fishing.mdx` |
| Leaderboard: Giveaway | `leaderboard/giveaway.mdx` |
| Leaderboard: Ending a stream | `leaderboard/ending-a-stream.mdx` |
| Leaderboard: Manual setup | `leaderboard/manual-setup.mdx` |
| Leaderboard: Standings page | `leaderboard/standings-page.mdx` |
| Leaderboard: Data and troubleshooting | `leaderboard/data.mdx` |
| Countdown | `countdown.mdx` |

Links between pages are written root-relative as if `mintlify/` were its own site (`/install`, not `/stream-scripts/install`); the parent adds the prefix when it aggregates.

## Navigation

`mintlify/docs.json` holds only `$schema` and `navigation`. The navigation is one **Docs** tab with three groups: **Get started** (Overview, Install), **Leaderboard** and **Countdown**. Every page is in the navigation exactly once, and every navigation entry is a page.

## Preview

`mint dev` refuses a `docs.json` without `theme` and `name`. `npm run docs:preview` runs `bin/mint-preview.mjs`, which mirrors `mintlify/` into a temporary folder, adds the parent's theme, colours and this product's name to the copy, keeps the copy in step with edits, and runs `mint dev` there.

## Publishing

The parent site pulls `mintlify/` when it rebuilds. `.github/workflows/notify-docs.yml` asks it to rebuild on every push to `main` that changes `mintlify/`, and when started by hand. It signs in as the organization's docs GitHub App (`DOCS_APP_CLIENT_ID` organization variable, `DOCS_APP_PRIVATE_KEY` organization secret) with a token limited to the parent repository, never a personal token.

## Decisions & Alternatives

| Decision | Alternatives considered | Why |
|---|---|---|
| Keep `site/` and its Pages workflow beside `mintlify/` | Remove `site/` in the same change | The GitHub Pages site stays until the Mintlify product is live and checked; removing it is a separate change. |
| Navigation-only `docs.json` | A full `docs.json` with theme and name | The parent ignores site settings from sources, and a second copy would drift from the parent's. |
| A preview script that adds the site settings to a temporary copy | Committing a second `docs.json` for preview | The committed file stays navigation-only, and the preview never writes into `mintlify/`. |
