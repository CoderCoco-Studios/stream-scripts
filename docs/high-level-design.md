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

The same guides are published as MDX pages in `mintlify/`, which the CoderCoco Studios docs site
gathers in as this repository's product; a push that changes them asks that site to rebuild.

A trivia quiz runs as a startup script of its own, which hears chat and channel point redemptions itself, posts
questions and hints in chat, and records each winner as leaderboard points through the leaderboard service.

The leaderboard and the quiz can be tried without a stream: practice mode gives their real code a pretend
Firebot, with pretend viewers and a pretend clock, and keeps its points apart from the real standings.

A script that has to remember things between streams keeps them in a data file in the Firebot
profile, separate from the installed scripts, so installing an update leaves it alone.

A startup script, which Firebot starts once and keeps running, owns that data file while Firebot
runs: the stream script reads and writes through it, so there is one copy to keep consistent and
a save that cannot happen yet is kept and retried. The same script serves a read-only web page of
the data from Firebot's own web server, for the streamer to open in a browser. The installer
registers that script as a Firebot startup script, so the streamer has nothing to add by hand.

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
    data[(points history)]
    service[leaderboard service] --> release
    leaderboard <--> service
    service <--> data
    service --> browser[browser on the streaming machine]
    release --> installer[installer]
    installer --> firebot[Firebot profile]
    generic[generic check] -.guards.-> release
    generic -.guards.-> site[documentation site]
    site -.guides.-> firebot
    mintlify[Mintlify docs] -.guides.-> firebot
    generic -.guards.-> mintlify
```

| Component | Design | Specs |
|---|---|---|
| countdown | [design](intent/countdown/countdown-design.md) | [`CD-*`](intent/countdown/countdown-specs.md) |
| leaderboard | [design](intent/leaderboard/leaderboard-design.md) | [`LB-*`](intent/leaderboard/leaderboard-specs.md) |
| leaderboard service | [design](intent/leaderboard-service/leaderboard-service-design.md) | [`LBS-*`](intent/leaderboard-service/leaderboard-service-specs.md) |
| web UI | [design](intent/web-ui/web-ui-design.md) | [`WUI-*`](intent/web-ui/web-ui-specs.md) |
| placement rewards | [design](intent/placement-rewards/placement-rewards-design.md) | [`LBR-*`](intent/placement-rewards/placement-rewards-specs.md) |
| quiz | [design](intent/quiz/quiz-design.md) | [`QZ-*`](intent/quiz/quiz-specs.md) |
| logging | [design](intent/logging/logging-design.md) | [`LOG-*`](intent/logging/logging-specs.md) |
| practice mode | [design](intent/practice-mode/practice-mode-design.md) | [`PRC-*`](intent/practice-mode/practice-mode-specs.md) |
| installer | [design](intent/installer/installer-design.md) | [`INST-*`](intent/installer/installer-specs.md) |
| release | [design](intent/release/release-design.md) | [`REL-*`](intent/release/release-specs.md) |
| generic | [design](intent/generic/generic-design.md) | [`GEN-*`](intent/generic/generic-specs.md) |
| site | [design](intent/site/site-design.md) | [`SITE-*`](intent/site/site-specs.md) |
| mintlify | [design](intent/mintlify/mintlify-design.md) | [`MINT-*`](intent/mintlify/mintlify-specs.md) |

## Key Design Decisions

*(not yet specified; see each component design)*

## Success Metrics

*(not yet specified)*
