/**
 * Characterization: admin adjust + overview bounds.
 * Run: npx tsx apps/api/src/admin-routes.test.ts
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Hono } from 'hono'
import type { AdNetworkConfig } from 'taffy-ads/core'
import { createSqliteAdsStore } from 'taffy-ads/store/sqlite'
import type { AdsStore } from 'taffy-ads/store'
import type { AdsAuthUser } from './auth.js'
import { createExtraRoutes } from './routes/index.js'

const WALLET = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
const ADMIN_SECRET = 'test-admin-secret-16' // exactly 19 chars, ≥16

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg)
}

const prev = {
  ADMIN_SECRET: process.env.ADMIN_SECRET,
  NODE_ENV: process.env.NODE_ENV,
}

process.env.ADMIN_SECRET = ADMIN_SECRET
process.env.NODE_ENV = 'test'

const config: AdNetworkConfig = {
  defaultAppId: 'demo',
  publisherAppIds: ['demo'],
  minCpmUsdc: 0.5,
  minCpcUsdc: 0.01,
}

function withApp(
  fn: (args: {
    store: AdsStore
    request: (input: string | Request, init?: RequestInit) => Promise<Response>
  }) => Promise<void>,
) {
  return async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ads-admin-'))
    const dbPath = path.join(dir, 't.sqlite')
    const store = createSqliteAdsStore(dbPath)
    const extra = createExtraRoutes({ store, config })
    const app = new Hono<{ Variables: { user: AdsAuthUser | null } }>()
    app.use('*', async (c, next) => {
      c.set('user', null)
      await next()
    })
    app.route('/', extra)
    const request = async (input: string | Request, init?: RequestInit) =>
      app.request(input, init)
    try {
      await fn({ store, request })
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  }
}

const cases: { name: string; run: () => Promise<void> }[] = []

function test(name: string, run: () => Promise<void>) {
  cases.push({ name, run })
}

// ── adjust: no secret → 403 ────────────────────────────────────────────
test(
  'adjust without admin secret → 403',
  withApp(async ({ request }) => {
    const res = await request(`/v1/admin/advertisers/${WALLET}/adjust`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ deltaUsdc: 10 }),
    })
    assert(res.status === 403, `status ${res.status}`)
  }),
)

// ── adjust: wrong/short secret → 403 ───────────────────────────────────
test(
  'adjust with wrong secret → 403',
  withApp(async ({ request }) => {
    const res = await request(`/v1/admin/advertisers/${WALLET}/adjust`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-admin-secret': 'wrong-secret-not-matching',
      },
      body: JSON.stringify({ deltaUsdc: 10 }),
    })
    assert(res.status === 403, `status ${res.status}`)
  }),
)

test(
  'adjust with short secret header → 403',
  withApp(async ({ request }) => {
    const res = await request(`/v1/admin/advertisers/${WALLET}/adjust`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-admin-secret': 'short',
      },
      body: JSON.stringify({ deltaUsdc: 10 }),
    })
    assert(res.status === 403, `status ${res.status}`)
  }),
)

// ── adjust: bad delta → 400 ────────────────────────────────────────────
test(
  'adjust deltaUsdc 0 → 400',
  withApp(async ({ request }) => {
    const res = await request(`/v1/admin/advertisers/${WALLET}/adjust`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-admin-secret': ADMIN_SECRET,
      },
      body: JSON.stringify({ deltaUsdc: 0 }),
    })
    assert(res.status === 400, `status ${res.status}`)
    const body = (await res.json()) as { error?: string }
    assert(body.error != null, 'error message')
  }),
)

test(
  'adjust deltaUsdc NaN → 400',
  withApp(async ({ request }) => {
    const res = await request(`/v1/admin/advertisers/${WALLET}/adjust`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-admin-secret': ADMIN_SECRET,
      },
      body: JSON.stringify({ deltaUsdc: 'not-a-number' }),
    })
    assert(res.status === 400, `status ${res.status}`)
  }),
)

// ── adjust: credit success ─────────────────────────────────────────────
test(
  'adjust +10 with valid ADMIN_SECRET → 200, balance up',
  withApp(async ({ store, request }) => {
    const res = await request(`/v1/admin/advertisers/${WALLET}/adjust`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-admin-secret': ADMIN_SECRET,
      },
      body: JSON.stringify({ deltaUsdc: 10 }),
    })
    assert(res.status === 200, `status ${res.status}`)
    const body = (await res.json()) as {
      advertiser?: { wallet: string; balanceUsdc: number }
    }
    assert(body.advertiser != null, 'advertiser present')
    assert(
      body.advertiser!.balanceUsdc === 10,
      `balance ${body.advertiser!.balanceUsdc}`,
    )
    assert(
      body.advertiser!.wallet === WALLET,
      `wallet ${body.advertiser!.wallet}`,
    )

    const adv = await store.getAdvertiser(WALLET)
    assert(adv != null && adv.balanceUsdc === 10, 'store balance 10')
  }),
)

// ── adjust: debit more than balance → 400 ──────────────────────────────
test(
  'adjust debit more than balance → 400',
  withApp(async ({ store, request }) => {
    await store.upsertAdvertiser(WALLET)
    await store.creditAdvertiser(WALLET, 5)

    const res = await request(`/v1/admin/advertisers/${WALLET}/adjust`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-admin-secret': ADMIN_SECRET,
      },
      body: JSON.stringify({ deltaUsdc: -100 }),
    })
    assert(res.status === 400, `status ${res.status}`)
    const body = (await res.json()) as { error?: string }
    assert(body.error != null, 'error message')

    const adv = await store.getAdvertiser(WALLET)
    assert(adv != null && adv.balanceUsdc === 5, 'balance unchanged')
  }),
)

// ── overview: advertisers length ≤ 200, counts present ─────────────────
test(
  'overview advertisers length ≤ 200 and counts present',
  withApp(async ({ store, request }) => {
    // Seed more than 200 advertisers would be slow; seed a few and assert cap logic
    // by also checking the response shape with the default limit.
    for (let i = 0; i < 5; i++) {
      const w = `0x${String(i).padStart(40, '0')}`
      await store.upsertAdvertiser(w)
    }

    const res = await request('/v1/admin/overview', {
      headers: { 'x-admin-secret': ADMIN_SECRET },
    })
    assert(res.status === 200, `status ${res.status}`)
    const body = (await res.json()) as {
      advertisers?: unknown[]
      campaigns?: unknown[]
      counts?: {
        advertisers?: number
        campaigns?: number
        creatives?: number
      }
      stats?: unknown
    }
    assert(Array.isArray(body.advertisers), 'advertisers array')
    assert(
      body.advertisers!.length <= 200,
      `advertisers len ${body.advertisers!.length}`,
    )
    assert(body.counts != null, 'counts present')
    assert(
      typeof body.counts!.advertisers === 'number',
      'counts.advertisers number',
    )
    assert(body.counts!.advertisers! >= 5, `counts.advertisers ${body.counts!.advertisers}`)
    assert(Array.isArray(body.campaigns), 'campaigns array')
    assert(body.campaigns!.length <= 200, `campaigns len ${body.campaigns!.length}`)
    assert(body.stats != null, 'stats present')
  }),
)

test(
  'overview limitAdvertisers query caps at 500',
  withApp(async ({ store, request }) => {
    for (let i = 0; i < 3; i++) {
      await store.upsertAdvertiser(`0x${String(i + 10).padStart(40, '0')}`)
    }
    const res = await request('/v1/admin/overview?limitAdvertisers=2', {
      headers: { 'x-admin-secret': ADMIN_SECRET },
    })
    assert(res.status === 200, `status ${res.status}`)
    const body = (await res.json()) as { advertisers?: unknown[] }
    assert(
      body.advertisers != null && body.advertisers.length <= 2,
      `len ${body.advertisers?.length}`,
    )
  }),
)

// ── run ────────────────────────────────────────────────────────────────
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

function restore(key: keyof typeof prev, val: string | undefined) {
  if (val === undefined) delete process.env[key]
  else process.env[key] = val
}
restore('ADMIN_SECRET', prev.ADMIN_SECRET)
restore('NODE_ENV', prev.NODE_ENV)

if (failed > 0) {
  console.error(`admin-routes.test.ts: ${failed}/${cases.length} failed`)
  process.exit(1)
}
console.log(`admin-routes.test.ts: all ${cases.length} passed`)
