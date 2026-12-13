# High-Level Design: stream-scripts

## Problem

Stream automation for Firebot and OBS has to be built, installed and kept up to date on the
streaming machine, and sharing it must not expose anything from that machine or its owner.

## Approach

Each stream script is written in TypeScript and bundled to a self-contained file Firebot loads.
A manually started workflow publishes the files as a GitHub release, and one Windows command installs or
updates them in the logged-in Firebot profile.

A script that needs many Firebot triggers comes with a Firebot setup file, which creates them in
one import.

A documentation site, built from pages in the repository and published to GitHub Pages on every
change to `main`, holds the install and setup guides. Each guide lives there once; a README
gives a summary and links to it.

A script that has to remember things between streams keeps them in a data file in the Firebot
profile, separate from the installed scripts, so installing an update leaves it alone.

A streamer who wants to look at that data in a browser gets a read-only web page from a startup
script, which Firebot keeps running and which serves the page from Firebot's own web server. The
page reads the data file and never changes it, so it is always as current as the data.

## Target Users

A streamer running Firebot v5 on Windows with its OBS integration connected, including anyone
else who clones the repository.

## Goals

*(not yet specified)*

## Non-Goals

*(not yet specified)*

## Tenets

- **Generic over convenient.** A feature that needs a personal value takes it as input or discovers it while running.

## System Design

```mermaid
flowchart LR
    countdown[countdown scripts] --> release[release]
    leaderboard[leaderboard script] --> release
    leaderboard <--> data[(points history)]
    page[leaderboard page] --> release
    data --> page
    page --> browser[browser on the streaming machine]
    release --> installer[installer]
    installer --> firebot[Firebot profile]
    generic[generic check] -.guards.-> release
    generic -.guards.-> site[documentation site]
    site -.guides.-> firebot
```

| Component | Design | Specs |
|---|---|---|
| countdown | [design](intent/countdown/countdown-design.md) | [`CD-*`](intent/countdown/countdown-specs.md) |
| leaderboard | [design](intent/leaderboard/leaderboard-design.md) | [`LB-*`](intent/leaderboard/leaderboard-specs.md) |
| leaderboard page | [design](intent/leaderboard-page/leaderboard-page-design.md) | [`LBP-*`](intent/leaderboard-page/leaderboard-page-specs.md) |
| installer | [design](intent/installer/installer-design.md) | [`INST-*`](intent/installer/installer-specs.md) |
| release | [design](intent/release/release-design.md) | [`REL-*`](intent/release/release-specs.md) |
| generic | [design](intent/generic/generic-design.md) | [`GEN-*`](intent/generic/generic-specs.md) |
| site | [design](intent/site/site-design.md) | [`SITE-*`](intent/site/site-specs.md) |

## Key Design Decisions

*(not yet specified; see each component design)*

## Success Metrics

*(not yet specified)*
