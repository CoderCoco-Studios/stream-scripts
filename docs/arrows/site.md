# Arrow: site

Publishes the install and setup guides as a documentation site on GitHub Pages.

## Status

**MAPPED** — sampled 2026-12-11. The site has never been published.

## References

### HLD
- docs/high-level-design.md

### LLD
- docs/intent/site/site-design.md

### EARS
- docs/intent/site/site-specs.md (19 specs, `SITE-*`)

### Tests
- tools/site.test.mjs

### Code
- site/ (pages, `.vitepress/config.mjs`, `.vitepress/sidebar.mjs`, `.vitepress/base.mjs`)
- .github/workflows/site.yml
- .github/workflows/ci.yml (`site` job)
- README.md, firebot/leaderboard/README.md, firebot/countdown/README.md (links to the site)

## Architecture

**Purpose:** Give each setup task a short page with a sidebar and search, and keep each guide in one place.

**Key Components:**
1. `site/` — the Markdown pages and the VitePress configuration
2. `site.yml` — builds and publishes on pushes to `main`
3. `ci.yml` `site` job — builds on pull requests, so a broken link fails the pull request

## Spec Coverage

| Category | Spec IDs | Implemented | Deferred | Gaps |
|----------|----------|-------------|----------|------|
| Pages | SITE-001 to SITE-004 | 4 | 0 | 0 |
| READMEs | SITE-005 to SITE-007 | 3 | 0 | 0 |
| Build | SITE-008 to SITE-011 | 4 | 0 | 0 |
| Workflows | SITE-012 to SITE-019 | 8 | 0 | 0 |

**Summary:** 19 of 19 specs implemented.

## Key Findings

1. **Never published** — `site.yml` has not run; its tests read the workflow files and do not run them.
2. **Links to headings are not checked** — the build checks that a linked page exists.

## Work Required

### Must Fix
1. Set the repository's Pages source to GitHub Actions, then check the first publish (SITE-013)
