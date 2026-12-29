# Mintlify docs specs

## Pages

- [x] **MINT-001**: `mintlify/` shall hold these pages, each an MDX file: `index.mdx`, `install.mdx`, `troubleshooting.mdx`, `countdown.mdx`, and under `leaderboard/`: `index.mdx`, `points.mdx`, `fishing.mdx`, `giveaway.mdx`, `ending-a-stream.mdx`, `manual-setup.mdx`, `standings-page.mdx` and `data.mdx`.
- [x] **MINT-002**: Every MDX file under `mintlify/` shall start with frontmatter that holds a non-empty `title` and a non-empty `description`.
- [x] **MINT-003**: No page under `mintlify/` shall link to a page by an address that starts with `/stream-scripts/`.

## Navigation

- [x] **MINT-004**: `mintlify/docs.json` shall hold no top-level key other than `$schema` and `navigation`.
- [x] **MINT-005**: Every MDX file under `mintlify/` shall be named exactly once in the pages of `mintlify/docs.json`'s navigation, by its path without the `.mdx` extension.
- [x] **MINT-006**: Every page named in `mintlify/docs.json`'s navigation shall be an MDX file that exists under `mintlify/`.

## Publishing

- [x] **MINT-007**: `notify-docs.yml` shall run only for pushes to `main` that change a file under `mintlify/`, and when started by hand.
- [x] **MINT-008**: `notify-docs.yml` shall sign in with a token from the `DOCS_APP_CLIENT_ID` organization variable and the `DOCS_APP_PRIVATE_KEY` organization secret, limited to the `codercoco-studios/docs` repository, and with it send a `docs-updated` repository dispatch to that repository.

## Preview

- [x] **MINT-009**: When `npm run docs:preview` runs, it shall serve `mintlify/` with `mint dev` from a temporary copy whose `docs.json` adds `theme` and `name`, leaving `mintlify/docs.json` unchanged.
