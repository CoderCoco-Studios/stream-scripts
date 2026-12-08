# Arrow: release

Builds, tests and publishes the scripts as a GitHub release.

## Status

**MAPPED** — last audited 2026-12-07 (git SHA `b93dc7d`). The publish workflow has never run.

## References

### HLD
- docs/high-level-design.md

### LLD
- docs/intent/release/release-design.md

### EARS
- docs/intent/release/release-specs.md (3 specs, `REL-*`)

### Tests
- none

### Code
- .github/workflows/release.yml
- .github/workflows/ci.yml (`test` job)

## Architecture

**Purpose:** Turn a version tag into the zip and `install.cmd` that the installer downloads.

**Key Components:**
1. `release.yml` — on a `v*` tag, builds, packages and publishes
2. `ci.yml` `test` job — builds and tests on Linux and Windows for pull requests and `main`

## Spec Coverage

| Category | Spec IDs | Implemented | Deferred | Gaps |
|----------|----------|-------------|----------|------|
| Publish | REL-001 to REL-003 | 3 | 0 | 0 |

**Summary:** 3 of 3 specs implemented.

## Key Findings

1. **Publishing is unguarded** — `release.yml:20-37` runs typecheck and build, not the tests or the generic check.
2. **A tag on any commit publishes** — `release.yml:3-5`; nothing requires the commit to be on `main`.

## Work Required

### Must Fix
1. Run tests and the generic check before publishing

### Should Fix
1. Decide whether only commits on `main` may be released
