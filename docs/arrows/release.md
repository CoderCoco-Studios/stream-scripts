# Arrow: release

Builds, tests and publishes the scripts as a GitHub release.

## Status

**MAPPED** — last audited 2026-12-08 (git SHA `e6c565d`). The publish workflow has never run.

## References

### HLD
- docs/high-level-design.md

### LLD
- docs/intent/release/release-design.md

### EARS
- docs/intent/release/release-specs.md (15 specs, `REL-*`)

### Tests
- tools/release.test.mjs
- tools/version-stamp.test.mjs

### Code
- .github/workflows/release.yml
- tools/release.mjs
- firebot/build.mjs
- cliff.toml
- .github/workflows/ci.yml (`test` job)

## Architecture

**Purpose:** Turn a manual run into the zip and `install.cmd` that the installer downloads, plus the Firebot setup files.

**Key Components:**
1. `release.yml` — started by hand; verifies, versions, summarises and publishes
2. `ci.yml` `test` job — builds and tests on Linux and Windows for pull requests and `main`

## Spec Coverage

| Category | Spec IDs | Implemented | Deferred | Gaps |
|----------|----------|-------------|----------|------|
| Publish | REL-001 to REL-015 | 15 | 0 | 0 |

**Summary:** 15 of 15 specs implemented.

## Key Findings

1. **Never run end to end** — `release.yml` has not been run.

## Work Required

### Must Fix
1. Run the first release and check the result (REL-002 to REL-011)
