# Specification

## Core principle

This repository is generic. Anyone can clone it and use it, and nothing in it comes from
anyone's machine or accounts. This overrides convenience: a feature that needs a personal value
takes it as input or discovers it while running.

Requirements use EARS wording. Each has an ID, and tests are named by that ID. Work in this
order: spec, then test, then code.

## Component specs

- [Countdown](firebot/countdown/SPEC.md) (`CD-*`)
- [Installer](installer/SPEC.md) (`INST-*`)

## Repository requirements

| ID | Requirement |
|---|---|
| GEN-001 | The repository shall contain no machine-specific paths, usernames, profile names, personal email addresses, session links or secrets. |
| GEN-002 | The scripts and installer shall discover machine-specific values at run time or take them as input. |
| GEN-003 | When a pull request's files or commits violate GEN-001, CI shall fail. |

## Limits of enforcement

`tools/check-generic.mjs` recognises user-home paths, email addresses, session links and common
token formats. It cannot recognise a bare username or profile name, so review still has to catch
those. It checks tracked files (except lockfiles) and the pull request's own commits, not older
history or pull request titles and bodies.
