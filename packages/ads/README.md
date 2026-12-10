# `taffy-ads`

Drop-in multi-app **ad network SDK** — typed HTTP client, view-based billing, React slots & headless hooks, zero-build `<taffy-ad>` Web Component, Web Crypto publisher signing, and embeddable Fetch/Hono server.

## Install

```bash
npm install taffy-ads
```

Compiled ESM + TypeScript declarations for **Node 22–26**, Bun, Deno, browsers, and Edge runtimes. All framework and database peers are optional:

- React UI/hooks: `react` & `react-dom` (`^18 || ^19`)
- Hono/Fetch server: `hono` (`^4`)
- SQLite store: `better-sqlite3` (`^13`) — or use zero-dependency `createMemoryAdsStore()` for demos/tests

## Subpath exports

| Export | Role |
|--------|------|
| `taffy-ads` | Root entry: `createTaffyClient`, `TaffyApiError`, signing helpers, core types |
| `taffy-ads/react` | `TaffyProvider`, `AdSlot`, `ThinkingAd`, `useAd`, `useThinkingAd` |
| `taffy-ads/react/styles.css` | Optional zero-Tailwind default theme (`--taffy-*` CSS variables) |
| `taffy-ads/embed` | Framework-agnostic `<taffy-ad>` Web Component & `adEmbedScript()` |
| `taffy-ads/server` | `createTaffyHandler`, `createTaffyProxyHandler`, signing, stores |
| `taffy-ads/client` | Runtime-agnostic typed HTTP client (ads, advertiser, auth, payments, x402, publishers) |
| `taffy-ads/client/admin` | `createAdminClient` for operators |
| `taffy-ads/crypto` | Web Crypto `signPublisherRequest`, `verifyPublisherSignature` |
| `taffy-ads/hono` | Hono router (`createAdsService`, `clientIpForRateLimit`) |
| `taffy-ads/store` | `AdsStore`, `createAdsStore`, `createMemoryAdsStore` |
| `taffy-ads/store/sqlite` | SQLite store adapter |
| `taffy-ads/store/memory` | Zero-dependency in-memory store adapter |
| `taffy-ads/agent` | Agent client wrapper (`createAdsAgentClient`) |
| `taffy-ads/core` | Core types & `normalizePlacement` |

---

## 1. Zero-build HTML / Any framework (`<taffy-ad>`)

Works in plain HTML, Vue, Svelte, Astro, or Angular with Shadow DOM theming:

```html
<script async src="https://ads.example.com/api/ads/v1/embed.js" data-app="my-app"></script>
<taffy-ad placement="sidebar" variant="strip"></taffy-ad>
```

Customize with CSS variables: `--taffy-bg`, `--taffy-surface`, `--taffy-border`, `--taffy-text`, `--taffy-muted`, `--taffy-radius`.

## 2. React (`taffy-ads/react`)

```tsx
import { TaffyProvider, AdSlot, useAd, ThinkingAd } from 'taffy-ads/react'
import 'taffy-ads/react/styles.css' // optional

export function App() {
  return (
    <TaffyProvider appId="my-app" baseUrl="/api/taffy">
      <AdSlot placement="sidebar" variant="strip" fallback={null} />
      <ThinkingAd active={isStreaming} idleFallback="Thinking…" />
    </TaffyProvider>
  )
}

// Or build 100% custom markup with the headless hook:
function CustomSlot() {
  const { creative, linkProps } = useAd({ placement: 'native_feed' })
  if (!creative || !linkProps) return null
  return <a {...linkProps}>{creative.title}</a>
}
```

## 3. Server proxy (Next.js / Edge / Node)

A browser embed needs only your app id. Proxy through your own server if you
prefer first-party requests or the network requires signatures. The secret stays
server-side, and `getClientIp` must come from your platform, never from a header
the visitor can set:

```ts
// app/api/taffy/[...path]/route.ts
import { createTaffyProxyHandler } from 'taffy-ads/server'

const handler = createTaffyProxyHandler({
  upstreamBaseUrl: 'https://ads.example.com/api/ads',
  appId: 'my-app',
  publisherSecret: process.env.TAFFY_PUBLISHER_SECRET!,
  getClientIp: (request) => request.headers.get('x-real-ip') ?? undefined,
  basePath: '/api/taffy',
})

export const GET = handler
export const POST = handler
```

## 4. Typed Client & Agents

```ts
import { createTaffyClient } from 'taffy-ads'

const taffy = createTaffyClient({
  baseUrl: 'https://ads.example.com/api/ads',
  appId: 'my-app',
  apiKey: process.env.TAFFY_API_KEY,
  publisherSecret: process.env.TAFFY_PUBLISHER_SECRET,
})

const served = await taffy.ads.serve({ placement: 'sidebar' })
```

## How billing works

Serving is free for advertisers. The slot components report a view when an ad is
at least half visible for one second, and link through `/v1/r/:impressionId` so
clicks are counted once. If you render ads yourself with `useAd`, spread
`linkProps` (it carries the `ref` that tracks views) onto your link.

## 5. Embed the Ad Server (`taffy-ads/server`)

```ts
import { createMemoryAdsStore, createTaffyHandler } from 'taffy-ads/server'

export const handler = createTaffyHandler({
  store: createMemoryAdsStore(), // or createSqliteAdsStore('./data/ads.sqlite')
  basePath: '/api/ads',
  config: {
    defaultAppId: 'my-app',
    publisherAppIds: ['my-app'],
    placements: ['sidebar', 'native_feed', 'llm_thinking', 'hero_banner'],
    minCpmUsdc: 0.5,
    minCpcUsdc: 0.01,
  },
})
```

More runnable starters live in [`examples/`](../../examples).
