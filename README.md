# stream-scripts

Scripts for my streams (Firebot, OBS).

The guides live on the documentation site: <https://codercoco-studios.github.io/stream-scripts/>. To install or update the scripts, see the
[install guide](https://codercoco-studios.github.io/stream-scripts/install).

## Documentation site

The pages are in `site/`. To preview them, run `npm install`, then `npm run dev`, in `site/`.
The site publishes on every push to `main`.

One-time step: in the repository's Settings > Pages, set Source to GitHub Actions. If a push to
`main` came first, its `site` run failed; run it again, or start the workflow by hand on `main`
(`gh workflow run site.yml`).

## Cut a release

In GitHub, open Actions > release > Run workflow on `main`. Or:

```bash
gh workflow run release.yml
```

`auto` picks the version from the Conventional Commit messages; `major`, `minor` and `patch`
override it. The first release is `v0.1.0`. Publishing needs the tests and the generic check to
pass.

The notes start with a Claude-written summary if the repository has a
`CLAUDE_CODE_OAUTH_TOKEN` Actions secret (create one with `claude setup-token`). Without it, or if
the summary fails, the release still publishes with the full changelog.
