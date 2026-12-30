# stream-scripts

Scripts for my streams (Firebot, OBS): a points leaderboard, a trivia quiz and a countdown.

The guides live on the documentation site: <https://coder-coco.mintlify.app/stream-scripts/>. To install or update the scripts, see the
[install guide](https://coder-coco.mintlify.app/stream-scripts/install).

## Documentation

The docs are MDX pages in `mintlify/`, published as the Stream scripts product of the CoderCoco Studios docs site at
<https://coder-coco.mintlify.app/stream-scripts/>. `mintlify/docs.json` holds only the navigation; the parent site supplies the
theme. A push to `main` that changes `mintlify/` asks the parent site to rebuild.

To preview them, run `npm install`, then `npm run docs:preview`, at the repository root. Plain `mint dev` in `mintlify/` does not work,
because its `docs.json` has no theme or name. Before committing, run `npx mint broken-links` in `mintlify/`.

### Legacy site

The older VitePress site, [https://codercoco-studios.github.io/stream-scripts/](https://codercoco-studios.github.io/stream-scripts/), is built from `site/` and still publishes on every
push to `main`. To preview it, run `npm install`, then `npm run dev`, in `site/`.

One-time step: in the repository's Settings > Pages, set Source to GitHub Actions. If a push to
`main` came first, its `site` run failed; run it again, or start the workflow by hand on `main`
(`gh workflow run site.yml`).

## Code layout

Code is kept spread over several lines: one statement per line, braces on every block, and long
signatures, calls and chains wrapped. Prettier wraps at 80 columns and ESLint rejects condensed
code. Run `npm run format` to fix a file, and `npm run check:layout` to check (CI runs it).

## Cut a release

In GitHub, open Actions > release > Run workflow on `main`. Or:

```bash
gh workflow run release.yml
```

`auto` picks the version from the Conventional Commit messages; `major`, `minor` and `patch`
override it. The first release is `v0.1.0`. Publishing needs the tests and the generic check to
pass.

Every script is built with the release version, without its `v`, in `STREAM_SCRIPTS_VERSION`, so the
version Firebot lists for each script equals the git tag. A build without it reports `0.0.0-dev`.

The notes start with a Claude-written summary if the repository has a
`CLAUDE_CODE_OAUTH_TOKEN` Actions secret (create one with `claude setup-token`). Without it, or if
the summary fails, the release still publishes with the full changelog.
