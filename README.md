# Taffy

A self-hosted ad network and its SDK: put ads in your apps and sites, sell the
slots for USDC, and pay publishers a share. MIT licensed.

- **SDK** — [`taffy-ads`](./packages/ads) on npm: React slots, a `<taffy-ad>`
  Web Component, a typed client and an embeddable server.
- **Server** — HTTP API, payment orders and x402, creative review, publishers.
- **Console** — advertisers, publishers and operators sign in with a wallet.

## How it works

1. **Serve**: `GET /api/ads/v1/serve?appId=&placement=` returns a creative. Free.
2. **View**: the SDK reports an ad that was actually seen. CPM bills `bid/1000`.
3. **Click**: the ad links through `/api/ads/v1/r/{impressionId}`. CPC bills `bid`.
4. **Pay**: advertisers top up in USDC on Base; approved publishers earn a share.

One visitor can bill a campaign at most 5 views and 1 click a day. Details:
[how it works](./docs/HOW_IT_WORKS.md) · [pricing](./docs/PRICING.md) ·
[security](./docs/SECURITY.md).

## Show ads on a site

```bash
npm install taffy-ads
```

```tsx
import { TaffyProvider, AdSlot } from 'taffy-ads/react'
import 'taffy-ads/react/styles.css' // optional

<TaffyProvider appId="my-app" baseUrl="https://ads.example.com/api/ads">
  <AdSlot placement="sidebar" variant="strip" />
</TaffyProvider>
```

Without a build step:

```html
<script async src="https://ads.example.com/api/ads/v1/embed.js" data-app="my-app"></script>
<taffy-ad placement="sidebar" variant="strip"></taffy-ad>
```

The [SDK readme](./packages/ads/README.md) covers hooks, the server proxy and
agents. Runnable starters are in [`examples/`](./examples).

## Run the network

Node.js 22–26.

```bash
cp .env.example .env
# To try it without a chain:
#   SETTLEMENT_ADAPTER=mock
#   ALLOW_MOCK_SETTLEMENT=1
#   ADMIN_WALLETS=0xYourWallet
npm install --legacy-peer-deps
npm run dev          # API on :3040, console on :5174
```

For production, set your name, domain, treasury and apps
([white label](./docs/WHITE_LABEL.md)), then follow [deploy](./docs/DEPLOY.md):

```bash
docker compose -f deploy/docker-compose.yml --env-file .env up -d --build
```

## Docs

| Doc | Contents |
|-----|----------|
| [Architecture](./docs/ARCHITECTURE.md) | Layout, extension points, money rules |
| [Environment](./docs/ENV.md) | Every setting |
| [Deploy](./docs/DEPLOY.md) / [Operations](./docs/OPERATIONS.md) | Hosting, backups, review, payouts |
| [Agents](./docs/AGENT.md) / [x402](./docs/X402.md) | Buying ads from code |
| [Security](./docs/SECURITY.md) | Threat model and its limits |

## Contributing

See [CONTRIBUTING.md](./CONTRIBUTING.md). Report vulnerabilities as described in
[SECURITY.md](./SECURITY.md), not in public issues.
