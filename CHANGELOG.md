# Changelog

All notable changes to this project are documented here.
Format inspired by [Keep a Changelog](https://keepachangelog.com/). SemVer for published packages.

## [0.3.0] — 2026-12

First public release.

- `taffy-ads` SDK: typed client, React slots and hooks, `<taffy-ad>` Web
  Component, signed publisher proxy, and an embeddable server.
- Ad server: CPM billed on a seen view and CPC on a click, per-visitor daily
  caps, creative review, third-party publishers with held earnings.
- Advertisers top up in USDC on Base, from the console or over x402.
- Console and legal pages take the operator's name and settings at run time.

Known: the browser wallet libraries pin an older `zod`, so a full `npm audit`
of the console reports it.
