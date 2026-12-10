# Architecture

A self-hostable multi-app ad network: CPM/CPC campaigns, house ads, USDC
top-ups, publisher payouts, an HTTP API and an optional console.

## Layers

```
packages/ads      taffy-ads, the SDK and the serving kernel
  core/           Types and placement helpers
  client/         Typed HTTP client; admin client on a subpath
  react/ embed/   Ad slots for React and the <taffy-ad> element
  server/         Fetch handler, signed publisher proxy
  hono/           Serve, view, click and redirect routes
  store/          AdsStore: SQLite (store/sqlite/) and in-memory, with shared rules
apps/api          Host server
  src/routes/     Auth, payments, campaigns, creatives, publishers, admin
  src/config.ts   Settings, checked at boot
  templates/      robots.txt, sitemap, llms.txt and similar, filled in per operator
apps/web          Home page and console
apps/mcp          Agent tools
deploy/           Container deployment
```

## Extension points

| Concern | How |
|---------|-----|
| **Settlement** | `SETTLEMENT_ADAPTER` and an adapter in `apps/api/src/settlement.ts` |
| **Store** | Implement `AdsStore`; run `store/store.test.ts` against it |
| **Brand** | Run-time settings, see [WHITE_LABEL.md](./WHITE_LABEL.md) |
| **Placements** | `placements` in the network config |
| **Policy** | Text checks in `content-policy.ts`, then human review |

## Money rules

1. Top-ups credit only through `claimAndCredit`: the unique transaction row and
   the balance change happen in one database transaction.
2. Billing happens only in `confirmView` and `settleClick`, each at most once per
   impression. Both stores take their rules from `store/rules.ts`.
3. Publisher earnings accrue in the same transaction as the advertiser debit.
4. Admin balance changes use `creditAdvertiser` / `debitAdvertiser`, never a
   payment claim.

## Store

SQLite, with one API writer. The same file holds the ledger, payment orders,
sessions, API keys and rate limits. Approved
creative images live in `DATA_DIR/media`.
