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
- docs/intent/release/release-specs.md (5 specs, `REL-*`)

### Tests
- tools/release.test.mjs (workflow wiring)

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
| Publish | REL-001 to REL-005 | 5 | 0 | 0 |

**Summary:** 5 of 5 specs implemented.

## Key Findings

1. **Never run end to end** — `release.yml` has not been triggered by a real tag.

## Work Required

### Must Fix
1. Push the first release tag and check the result (REL-002 to REL-005)
