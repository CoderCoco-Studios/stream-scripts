---
parent: high-level-design
prefix: REL
---

# Release

## Context and Design Philosophy

Running the release workflow is the only action needed to publish what the installer downloads:
it picks the version, writes the notes and creates the tag.

One release carries every script under `firebot/`. Each folder there is an npm package whose
`typecheck` and `build` scripts check it and bundle it into its `dist/`. Both workflows go through
all the folders, so a new script needs no workflow change.

## Workflows

`ci.yml` typechecks and builds every folder under `firebot/`, then runs the tests, on Linux and
Windows for pull requests and pushes to `main`.

`release.yml` is started by hand with a bump of `auto`, `major`, `minor` or `patch`:

| Job | Token | Does |
|-----|-------|------|
| `verify` | read | Runs `ci.yml` (tests and the generic check) on the commit |
| `prepare` | read | Refuses a commit that is not on `main`; picks the version; writes the changelog with git-cliff |
| `summarize` | read | Has Claude summarise the changelog, when `CLAUDE_CODE_OAUTH_TOKEN` is set |
| `publish` | write | Builds every script, packages them all in `stream-scripts.zip`, assembles the notes, creates the tag and release |

The first release, when no `v*` tag exists, is always `v0.1.0`, whatever bump is chosen.

`tools/release.mjs` holds the version choice and note assembly so they can be tested directly.
`cliff.toml` configures grouping and version bumps from Conventional Commit messages.

## Decisions & Alternatives

| Decision | Chosen | Alternatives Considered | Rationale |
|----------|--------|------------------------|-----------|
| Trigger | Manual run | `v*` tag push; every merge to `main` | Releasing stays deliberate, and nobody has to work out the next version |
| Version | git-cliff from commit messages, overridable | Typing the tag; a version file | No version-bump commit, so no separate token is needed to push one |
| Guarding a release | Reuse `ci.yml` as a called workflow | Repeating the steps in `release.yml` | One definition of "passing", including the Windows installer tests |
| AI summary | Separate read-only job; optional | A step inside `publish` | The model never runs beside a write token, and its failure never blocks a release |
| Action token | The job's read-only `github.token` | The action's default app token | The default can write to the repository |
| Assets | Zip plus `install.cmd` | One asset per script | [inferred] The installer downloads one file and gets a consistent set |
| Finding the scripts | Every folder under `firebot/` | A list of folders in each workflow | A script cannot be left out of CI or a release by forgetting to list it |

## Open Questions & Future Decisions

### Deferred
1. The publish workflow has never run; its tests cover version and note logic and the workflow wiring.
