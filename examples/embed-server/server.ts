/**
 * Zero-dependency embedded Taffy ad server using the Web-Standard Fetch
 * handler + in-memory store. Works in Node, Bun, Deno, or Next.js Route Handlers.
 *
 * Run with: npx tsx examples/embed-server/server.ts
 */
import { createMemoryAdsStore, createTaffyHandler } from 'taffy-ads/server'

const store = createMemoryAdsStore()

// Seed one demo house campaign + creative
await store.saveCampaign({
  id: 'camp_demo',
  advertiserWallet: 'house',
  name: 'Demo House Campaign',
  status: 'active',
  appIds: ['demo'],
  placements: ['sidebar', 'hero_banner'],
  bidType: 'cpm',
  bidUsdc: 0,
  dailyBudgetUsdc: null,
  totalBudgetUsdc: null,
  spentUsdc: 0,
  spentTodayUsdc: 0,
  spentDay: new Date().toISOString().slice(0, 10),
  house: true,
  createdAt: new Date().toISOString(),
})

await store.saveCreative({
  id: 'cr_demo_sidebar',
  campaignId: 'camp_demo',
  placement: 'sidebar',
  title: 'Ship faster with Taffy',
  body: 'Self-hosted ad slots with React hooks and zero-build Web Components.',
  href: 'https://example.com',
  weight: 1,
  active: true,
})

export const handler = createTaffyHandler({
  store,
  basePath: '/api/ads',
  corsOrigins: ['*'],
  config: {
    defaultAppId: 'demo',
    publisherAppIds: ['demo'],
    placements: ['sidebar', 'native_feed', 'llm_thinking', 'hero_banner'],
    minCpmUsdc: 0.5,
    minCpcUsdc: 0.01,
  },
})

// Quick self-test when executed directly
const res = await handler(
  new Request('http://localhost/api/ads/v1/serve?appId=demo&placement=sidebar'),
)
console.log('Serve status:', res.status, await res.json())
