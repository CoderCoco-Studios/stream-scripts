# Arrow: generic

Keeps anything from a person's machine or accounts out of the repository.

## Status

**MAPPED** — last audited 2026-12-07 (git SHA `b93dc7d`). Enforced on pull requests.

## References

### HLD
- docs/high-level-design.md

### LLD
- docs/intent/generic/generic-design.md

### EARS
- docs/intent/generic/generic-specs.md (3 specs, `GEN-*`)

### Tests
- tools/check-generic.test.mjs
- installer/install.test.mjs (GEN-002)

### Code
- tools/check-generic.mjs
- .github/workflows/ci.yml (`generic` job)
- CLAUDE.md

## Architecture

**Purpose:** Let anyone clone and use the repository without inheriting someone's details.

**Key Components:**
1. `check-generic.mjs` — scans tracked files, and the commits and added lines of a range
2. `generic` CI job — runs it on pull requests and `main`

## Spec Coverage

| Category | Spec IDs | Implemented | Deferred | Gaps |
|----------|----------|-------------|----------|------|
| Core | GEN-001 to GEN-003 | 3 | 0 | 0 |

**Summary:** 3 of 3 specs implemented, within the limits below.

## Key Findings

1. **Bare usernames and profile names are not detected** — `check-generic.mjs:8-16`.
2. **Pushes to `main` check files only** — `ci.yml:52`.
3. **Lockfiles and pull request titles and bodies are not scanned** — `check-generic.mjs:46`.

## Work Required

### Nice to Have
1. Scan pull request titles and bodies
