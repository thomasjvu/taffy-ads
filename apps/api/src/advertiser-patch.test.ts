/**
 * PATCH campaign/creative validation: appIds, budgets, imageUrl schemes.
 * Run: npx tsx apps/api/src/advertiser-patch.test.ts
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Hono } from 'hono'
import { createSqliteAdsStore } from 'taffy-ads/store/sqlite'
import type { AdsStore } from 'taffy-ads/store'
import type { AdNetworkConfig, Campaign, Creative } from 'taffy-ads/core'
import { createExtraRoutes } from './routes/index.js'
import type { AdsAuthUser } from './auth.js'

const WALLET = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg)
}

const config: AdNetworkConfig = {
  defaultAppId: 'demo',
  publisherAppIds: ['demo', 'app2'],
  minCpmUsdc: 0.5,
  minCpcUsdc: 2,
}

function baseCamp(overrides: Partial<Campaign> = {}): Campaign {
  const now = new Date().toISOString()
  return {
    id: 'camp_test1',
    advertiserWallet: WALLET,
    name: 'Test',
    status: 'draft',
    appIds: ['demo'],
    placements: ['sidebar'],
    bidType: 'cpm',
    bidUsdc: 1,
    dailyBudgetUsdc: null,
    totalBudgetUsdc: null,
    spentUsdc: 0,
    spentTodayUsdc: 0,
    spentDay: now.slice(0, 10),
    house: false,
    createdAt: now,
    ...overrides,
  }
}

function baseCr(overrides: Partial<Creative> = {}): Creative {
  return {
    id: 'cr_test1',
    campaignId: 'camp_test1',
    placement: 'sidebar',
    title: 'Hello',
    href: 'https://example.com',
    weight: 1,
    active: true,
    ...overrides,
  }
}

async function withApp(
  fn: (args: {
    store: AdsStore
    request: (path: string, init?: RequestInit) => Promise<Response>
  }) => Promise<void>,
) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ads-patch-'))
  const dbPath = path.join(dir, 't.sqlite')
  const store = createSqliteAdsStore(dbPath)
  await store.upsertAdvertiser(WALLET)
  await store.saveCampaign(baseCamp())
  await store.saveCreative(baseCr())

  const extra = createExtraRoutes({ store, config })
  const app = new Hono<{ Variables: { user: AdsAuthUser | null } }>()
  app.use('*', async (c, next) => {
    c.set('user', {
      address: WALLET,
      chainId: 4663,
      authVia: 'header',
    })
    await next()
  })
  app.route('/', extra)

  const request = async (p: string, init?: RequestInit) => app.request(p, init)
  try {
    await fn({ store, request })
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

const cases: { name: string; run: () => Promise<void> }[] = []
function test(name: string, run: () => Promise<void>) {
  cases.push({ name, run })
}

test(
  'PATCH campaign appIds * → 400',
  () =>
    withApp(async ({ request }) => {
      const res = await request('/v1/advertiser/campaigns/camp_test1', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ appIds: ['*'] }),
      })
      assert(res.status === 400, `status ${res.status}`)
      const body = (await res.json()) as { error?: string }
      assert(
        body.error != null && body.error.includes('*'),
        `error ${body.error}`,
      )
    }),
)

test(
  'PATCH campaign unknown appId → 400',
  () =>
    withApp(async ({ request }) => {
      const res = await request('/v1/advertiser/campaigns/camp_test1', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ appIds: ['not-a-publisher'] }),
      })
      assert(res.status === 400, `status ${res.status}`)
      const body = (await res.json()) as { error?: string }
      assert(
        body.error != null && body.error.includes('unknown appId'),
        `error ${body.error}`,
      )
    }),
)

test(
  'PATCH campaign negative dailyBudgetUsdc → 400',
  () =>
    withApp(async ({ request }) => {
      const res = await request('/v1/advertiser/campaigns/camp_test1', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dailyBudgetUsdc: -1 }),
      })
      assert(res.status === 400, `status ${res.status}`)
      const body = (await res.json()) as { error?: string }
      assert(
        body.error != null && body.error.includes('dailyBudgetUsdc'),
        `error ${body.error}`,
      )
    }),
)

test(
  'PATCH creative data: imageUrl → 400',
  () =>
    withApp(async ({ request }) => {
      const res = await request('/v1/advertiser/creatives/cr_test1', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageUrl: 'data:text/plain;base64,xxxx',
        }),
      })
      assert(res.status === 400, `status ${res.status}`)
      const body = (await res.json()) as { error?: string }
      assert(
        body.error != null && body.error.includes('imageUrl'),
        `error ${body.error}`,
      )
    }),
)

test(
  'PATCH campaign valid known appId works',
  () =>
    withApp(async ({ request, store }) => {
      const res = await request('/v1/advertiser/campaigns/camp_test1', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ appIds: ['app2'], dailyBudgetUsdc: 10 }),
      })
      assert(res.status === 200, `status ${res.status}`)
      const body = (await res.json()) as { campaign: Campaign }
      assert(
        body.campaign.appIds.includes('app2'),
        `appIds ${body.campaign.appIds}`,
      )
      assert(body.campaign.dailyBudgetUsdc === 10, 'budget set')
      const saved = await store.getCampaign('camp_test1')
      assert(saved?.appIds.includes('app2'), 'persisted appIds')
    }),
)

test(
  'PATCH campaign changing bid type rechecks the final floor',
  () =>
    withApp(async ({ request, store }) => {
      const res = await request('/v1/advertiser/campaigns/camp_test1', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bidType: 'cpc' }),
      })
      assert(res.status === 400, `status ${res.status}`)
      const saved = await store.getCampaign('camp_test1')
      assert(saved?.bidType === 'cpm', `bid type changed to ${saved?.bidType}`)
    }),
)

test(
  'PATCH campaign rejects invalid placements',
  () =>
    withApp(async ({ request }) => {
      const res = await request('/v1/advertiser/campaigns/camp_test1', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ placements: ['not-a-placement'] }),
      })
      assert(res.status === 400, `status ${res.status}`)
    }),
)

test(
  'PATCH campaign rejects empty replacement arrays and null body',
  () =>
    withApp(async ({ request }) => {
      const empty = await request('/v1/advertiser/campaigns/camp_test1', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ appIds: [] }),
      })
      assert(empty.status === 400, `empty appIds status ${empty.status}`)

      const nullBody = await request('/v1/advertiser/campaigns/camp_test1', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: 'null',
      })
      assert(nullBody.status === 400, `null body status ${nullBody.status}`)
    }),
)

test(
  'POST creative data: imageUrl → 400',
  () =>
    withApp(async ({ request }) => {
      const res = await request('/v1/advertiser/creatives', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          campaignId: 'camp_test1',
          placement: 'sidebar',
          title: 'Bad img',
          href: 'https://example.com',
          imageUrl: 'data:text/plain;base64,xxxx',
        }),
      })
      assert(res.status === 400, `status ${res.status}`)
      const body = (await res.json()) as { error?: string }
      assert(
        body.error != null && body.error.includes('imageUrl'),
        `error ${body.error}`,
      )
    }),
)

test(
  'POST campaign appIds * → 400',
  () =>
    withApp(async ({ request }) => {
      const res = await request('/v1/advertiser/campaigns', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Star camp',
          appIds: ['*'],
          placements: ['sidebar'],
          bidType: 'cpm',
          bidUsdc: 1,
        }),
      })
      assert(res.status === 400, `status ${res.status}`)
      const body = (await res.json()) as { error?: string }
      assert(
        body.error != null && body.error.includes('*'),
        `error ${body.error}`,
      )
    }),
)

let failed = 0
for (const t of cases) {
  try {
    await t.run()
    console.log(`ok  ${t.name}`)
  } catch (e) {
    failed++
    console.error(`FAIL ${t.name}:`, e instanceof Error ? e.message : e)
  }
}

if (failed) {
  console.error(`advertiser-patch.test.ts: ${failed}/${cases.length} failed`)
  process.exit(1)
}
console.log(`advertiser-patch.test.ts: all ${cases.length} passed`)
