---
parent: high-level-design
prefix: GEN
---

# Generic

## Context and Design Philosophy

This repository is generic. Anyone can clone it and use it, and nothing in it comes from
anyone's machine or accounts. This overrides convenience.

## Enforcement

`tools/check-generic.mjs` recognises user-home paths, email addresses, session links and common
token formats in tracked files and in a commit range's emails, messages and added lines. It
reports the kind of violation, never the matched value. The `generic` job in `ci.yml` runs it.

It cannot recognise a bare username or profile name, so review has to catch those. It does not
scan lockfiles, older history, or pull request titles and bodies. Pushes to `main` check files
only.

## Decisions & Alternatives

| Decision | Chosen | Alternatives Considered | Rationale |
|----------|--------|------------------------|-----------|
| Enforcement | In-repo script run by CI | Convention only; third-party scanner | [inferred] No dependency, and it also checks commit emails |
| Commit scan | Each commit's added lines | Final diff only | A value removed by a later commit is still in history |

## Open Questions & Future Decisions

### Deferred
1. Whether to scan pull request titles and bodies.
