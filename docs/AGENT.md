# Agent guide — Taffy

Taffy is a **multi-app ad network** with an **agent-first HTTP API**. Humans use the console; agents use OpenAPI, capability discovery, API keys, and (when enabled) **x402** top-ups.

The network is **adult-compatible** (mature inventory may appear where legal) but is **not limited to 18+ products**. All creatives must comply with the [Acceptable Use Policy](./ACCEPTABLE_USE.md) (no CSAM, hate, abuse, scams).

## What you can do as an agent

| Role | Actions |
|------|---------|
| **Advertiser agent** | Discover config → fund balance (x402 or payment order) → create campaigns/creatives → read stats |
| **Publisher agent** | `GET /v1/serve` for slots; billing follows real views and clicks, so automated callers earn nothing |
| **Operator agent** | Admin routes with `x-admin-secret` (ops only) |

## Discovery

```http
GET /api/ads/v1/agent
GET /api/openapi.json
GET /llms.txt
```

## Auth

| Mode | Status | Notes |
|------|--------|--------|
| Wallet `personal_sign` session | **Live** | `POST /v1/auth/challenge` → sign message → `POST /v1/auth/session` → httpOnly cookie |
| API keys `sk_ads_…` | **Live** | `Authorization: Bearer` or `x-api-key`; create via authenticated POST `/v1/advertiser/api-keys` |
| x402 payment header | **Live** | Top-up challenge + settle |
| Bare `x-wallet-address` header | Dev only | Requires `AUTH_ALLOW_HEADER_USER=1` and non-production; never in production |

## Policy

Creatives are scanned for hard-ban patterns (CSAM, hate, scams). Violations return `400` with `code` like `POLICY_CSAM`. Full rules: [ACCEPTABLE_USE.md](./ACCEPTABLE_USE.md), [TERMS.md](./TERMS.md).

## Core HTTP

See OpenAPI, [HOW_IT_WORKS.md](./HOW_IT_WORKS.md) and [X402.md](./X402.md). Routes are under `/api/ads/v1/`.
New paid creatives wait for human review before they serve.

## SDK / MCP

```ts
import { createAdsAgentClient } from 'taffy-ads/agent'
const ads = createAdsAgentClient({ baseUrl: 'https://ads.example/api/ads', apiKey: 'sk_ads_…' })
await ads.capabilities()
```

CLI bridge: `apps/mcp` (`ads_capabilities`, `ads_serve`, `ads_x402_challenge`).

Operators should use [DEPLOY.md](./DEPLOY.md) and [OPERATIONS.md](./OPERATIONS.md)
for production topology, release verification and backups.

## Placements

| Id | Use |
|----|-----|
| `sidebar` | Strip in app chrome |
| `native_feed` | Card in grids |
| `llm_thinking` | Sponsored line while an LLM/agent is generating |

## Legal

- [Terms](./TERMS.md) · [Privacy](./PRIVACY.md) · [Acceptable use](./ACCEPTABLE_USE.md) · [Legal index](./LEGAL.md)
