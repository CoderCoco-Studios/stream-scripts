---
parent: high-level-design
prefix: REL
---

# Release

## Context and Design Philosophy

A version tag is the only action needed to publish what the installer downloads.

## Workflows

`ci.yml` typechecks, builds and tests on Linux and Windows for pull requests and pushes to
`main`. `release.yml` runs on `v*` tags: it builds the countdown scripts, packages them with
`install.ps1` and a `VERSION` file as `stream-scripts.zip`, and creates a GitHub release with the
zip and `install.cmd`.

## Decisions & Alternatives

| Decision | Chosen | Alternatives Considered | Rationale |
|----------|--------|------------------------|-----------|
| Trigger | `v*` tag | Every merge to `main`; manual run | [inferred] Releasing stays a deliberate act |
| Assets | Zip plus `install.cmd` | One asset per script | [inferred] The installer downloads one file and gets a consistent set |

## Open Questions & Future Decisions

### Deferred
1. The publish workflow has never run.
