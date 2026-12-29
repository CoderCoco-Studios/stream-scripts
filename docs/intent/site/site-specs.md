# Site specs

## Pages

- [x] **SITE-001**: The documentation site shall have these pages, each a Markdown file under `site/`: `index.md` (home), `install.md`, `troubleshooting.md`, `countdown.md`, and under `leaderboard/`: `index.md` (setup), `points.md`, `fishing.md`, `giveaway.md`, `ending-a-stream.md`, `manual-setup.md`, `data.md` and `standings-page.md`.
- [x] **SITE-002**: Every Markdown file under `site/`, outside `node_modules` and `.vitepress`, other than `site/index.md`, shall be the target of exactly one link in the sidebar list in `site/.vitepress/sidebar.mjs`.
- [x] **SITE-003**: Every link in the sidebar list in `site/.vitepress/sidebar.mjs` shall point at a Markdown file that exists under `site/`.
- [x] **SITE-004**: The documentation site shall offer search over its own pages without calling an outside service.

## READMEs

- [x] **SITE-005**: `README.md`, `firebot/leaderboard/README.md` and `firebot/countdown/README.md` shall each hold at least one link that starts with the documentation site's published address, `https://codercoco-studios.github.io/stream-scripts/`.
- [x] **SITE-006**: For every link in a tracked README that starts with the documentation site's published address, the rest of the link's path, without any heading anchor, shall name a Markdown file under `site/`: an empty path or one ending in `/` names the `index.md` of that folder, and any other path names the file with `.md` added.
- [x] **SITE-007**: `README.md` shall say how to set the repository's GitHub Pages source to GitHub Actions.

## Build

- [x] **SITE-008**: When `npm run build` runs in `site/`, the build shall write the static documentation site to `site/.vitepress/dist`.
- [x] **SITE-009**: If a documentation site page links to a site page that does not exist, then the site build shall fail.
- [x] **SITE-010**: When the `SITE_BASE` environment variable holds a path other than `/`, the site build shall serve the documentation site under that path with exactly one slash at each end, so that `docs`, `/docs` and `/docs/` all give `/docs/`.
- [x] **SITE-011**: When the `SITE_BASE` environment variable is unset, empty or `/`, the site build shall serve the documentation site from `/`.

## Workflows

- [x] **SITE-012**: When a pull request is opened or updated, or commits are pushed to `main`, the `site` job of `ci.yml` shall build the documentation site with `SITE_BASE` unset, holding no permission but `contents: read`.
- [x] **SITE-013**: When commits are pushed to `main`, `site.yml` shall build the documentation site with `SITE_BASE` set to the base path that `actions/configure-pages` reports, and publish the result to GitHub Pages.
- [x] **SITE-014**: When `site.yml` is started by hand on `main`, it shall build and publish the documentation site as it does for a push to `main`.
- [x] **SITE-015**: When `site.yml` is started by hand on a branch other than `main`, it shall build the documentation site and not publish it.
- [x] **SITE-016**: If the site build fails in `site.yml`, then `site.yml` shall not publish.
- [x] **SITE-017**: The `build` job of `site.yml` shall hold no permission that can write to the repository or to GitHub Pages.
- [x] **SITE-018**: While a run of `site.yml` is in progress, a newer run of `site.yml` shall wait for it to finish and shall not cancel it.
- [x] **SITE-019**: `site.yml` shall run only for pushes to `main` and when started by hand.
