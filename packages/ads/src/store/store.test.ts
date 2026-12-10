/**
 * Money-path contract, run against every AdsStore.
 * Run: node --import tsx packages/ads/src/store/store.test.ts
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'
import type { Campaign, Publisher } from '../core/types.js'
import { createMemoryAdsStore } from './memory.js'
import { createSqliteAdsStore } from './sqlite.js'
import { WALLET_A, WALLET_B, baseCampaign, baseCreative } from './test-helpers.js'
import type { AdsStore } from './types.js'

const GUARD = { visitorKey: 'visitor-1', minAgeMs: 0, dailyCap: 100 }

async function seed(store: AdsStore, patch: Partial<Campaign> = {}, balance = 10) {
  if (balance > 0) await store.creditAdvertiser(WALLET_A, balance)
  else await store.upsertAdvertiser(WALLET_A)
  const camp = await store.saveCampaign(
    baseCampaign({ id: 'camp', advertiserWallet: WALLET_A, ...patch }),
  )
  await store.saveCreative(baseCreative({ id: 'cr', campaignId: camp.id }))
  return camp
}

let sequence = 0
async function impression(store: AdsStore, extra: { at?: string; appId?: string; visitorKey?: string } = {}) {
  const id = `imp_${++sequence}`
  await store.recordImpression({
    id,
    appId: 'demo',
    placement: 'sidebar',
    campaignId: 'camp',
    creativeId: 'cr',
    at: new Date().toISOString(),
    billedUsdc: 0,
    visitorKey: GUARD.visitorKey,
    ...extra,
  })
  return id
}

const view = (store: AdsStore, impressionId: string, guard = {}) =>
  store.confirmView({ ...GUARD, ...guard, impressionId })
const click = (store: AdsStore, impressionId: string, guard = {}) =>
  store.settleClick({ ...GUARD, ...guard, impressionId, click: { id: `clk_${++sequence}` } })
const balance = async (store: AdsStore) => (await store.getAdvertiser(WALLET_A))!.balanceUsdc
const spent = async (store: AdsStore) => (await store.getCampaign('camp'))!.spentUsdc

const publisher: Publisher = {
  appId: 'blog',
  name: 'Blog',
  wallet: WALLET_B,
  status: 'approved',
  revShareBps: 7000,
  origins: ['https://blog.example'],
  createdAt: new Date().toISOString(),
}

const cases: Record<string, (store: AdsStore) => Promise<void>> = {
  async 'serving records an impression without billing'(store) {
    await seed(store)
    await impression(store)
    assert.equal(await balance(store), 10)
    assert.deepEqual((await store.stats({})).byApp, [])
  },

  async 'a view bills CPM exactly once'(store) {
    await seed(store)
    const id = await impression(store)
    assert.deepEqual(await view(store, id), { ok: true, billedUsdc: 0.005 })
    assert.deepEqual(await view(store, id), { ok: false, reason: 'duplicate' })
    assert.equal(await balance(store), 9.995)
    assert.equal(await spent(store), 0.005)
    assert.equal((await store.stats({})).byApp[0]!.impressions, 1)
  },

  async 'views are refused when early, stale, or from another visitor'(store) {
    await seed(store)
    const fresh = await impression(store)
    assert.deepEqual(await view(store, fresh, { minAgeMs: 60_000 }), { ok: false, reason: 'too_early' })
    assert.deepEqual(await view(store, fresh, { visitorKey: 'other' }), { ok: false, reason: 'visitor' })
    const old = await impression(store, { at: new Date(Date.now() - 2 * 864e5).toISOString() })
    assert.deepEqual(await view(store, old), { ok: false, reason: 'expired' })
    assert.deepEqual(await view(store, 'imp_missing'), { ok: false, reason: 'invalid_impression' })
    assert.equal(await balance(store), 10)
  },

  async 'one visitor cannot be billed past the daily cap'(store) {
    await seed(store)
    for (let i = 0; i < 5; i++) await view(store, await impression(store), { dailyCap: 2 })
    assert.equal(await spent(store), 0.01)
    const other = await impression(store, { visitorKey: 'visitor-2' })
    await view(store, other, { dailyCap: 2, visitorKey: 'visitor-2' })
    assert.equal(await spent(store), 0.015)
  },

  async 'a click bills CPC once per impression and once per visitor'(store) {
    await seed(store, { bidType: 'cpc', bidUsdc: 0.25 })
    const first = await impression(store)
    assert.deepEqual(await click(store, first, { dailyCap: 1 }), { ok: true, billedUsdc: 0.25 })
    assert.deepEqual(await click(store, first), { ok: false, reason: 'duplicate' })
    const second = await impression(store)
    assert.deepEqual(await click(store, second, { dailyCap: 1 }), { ok: true, billedUsdc: 0, capped: true })
    assert.equal(await balance(store), 9.75)
    assert.equal((await store.stats({})).byCampaign[0]!.clicks, 2)
  },

  async 'an unfunded click stays billable once funded'(store) {
    await seed(store, { bidType: 'cpc', bidUsdc: 1 }, 0)
    const id = await impression(store)
    assert.deepEqual(await click(store, id), { ok: false, reason: 'insufficient' })
    await store.creditAdvertiser(WALLET_A, 1)
    assert.deepEqual(await click(store, id), { ok: true, billedUsdc: 1 })
  },

  async 'budgets and paused campaigns stop billing'(store) {
    await seed(store, { dailyBudgetUsdc: 0.005 })
    await view(store, await impression(store))
    assert.deepEqual(await view(store, await impression(store)), { ok: false, reason: 'budget' })
    assert.equal(await spent(store), 0.005)
    await store.saveCampaign({ ...(await store.getCampaign('camp'))!, status: 'paused', dailyBudgetUsdc: null })
    assert.deepEqual(await view(store, await impression(store)), { ok: true, billedUsdc: 0 })
    assert.equal(await spent(store), 0.005)
  },

  async 'house ads count but never bill'(store) {
    await seed(store, { house: true }, 0)
    assert.deepEqual(await view(store, await impression(store)), { ok: true, billedUsdc: 0 })
    assert.equal((await store.stats({})).byApp[0]!.impressions, 1)
  },

  async 'only approved, funded, targeted creatives are eligible'(store) {
    await seed(store)
    const eligible = async (app = 'demo') => (await store.listEligibleCreatives(app, 'sidebar')).length
    assert.equal(await eligible(), 1)
    assert.equal(await eligible('elsewhere'), 0)
    const creative = (await store.getCreative('cr'))!
    for (const reviewStatus of ['pending', 'rejected'] as const) {
      await store.saveCreative({ ...creative, reviewStatus })
      assert.equal(await eligible(), 0, reviewStatus)
    }
    await store.saveCreative({ ...creative, reviewStatus: 'approved', active: false })
    assert.equal(await eligible(), 0)
    await store.saveCreative({ ...creative, reviewStatus: 'approved' })
    await store.debitAdvertiser(WALLET_A, 10)
    assert.equal(await eligible(), 0, 'unfunded')
  },

  async 'a top-up transaction is credited once'(store) {
    const args = { txHash: '0xABC', wallet: WALLET_A, amountUsd: 5 }
    assert.equal((await store.claimAndCredit(args)).ok, true)
    assert.deepEqual(await store.claimAndCredit({ ...args, txHash: '0xabc' }), { ok: false, reason: 'already_claimed' })
    assert.deepEqual(await store.claimAndCredit({ ...args, txHash: '0xdef', amountUsd: -1 }), { ok: false, reason: 'invalid_amount' })
    assert.equal(await balance(store), 5)
    await assert.rejects(() => store.creditAdvertiser(WALLET_A, Number.NaN))
  },

  async 'saving a campaign keeps its spend'(store) {
    const camp = await seed(store)
    await view(store, await impression(store))
    await store.saveCampaign({ ...camp, name: 'Renamed' })
    assert.equal(await spent(store), 0.005)
  },

  async 'publisher earnings accrue, hold, reverse and pay out'(store) {
    await seed(store, { appIds: ['blog'], bidType: 'cpc', bidUsdc: 1 })
    await store.savePublisher(publisher)
    await click(store, await impression(store, { appId: 'blog' }))
    const [row] = await store.listEarnings('blog')
    assert.equal(row!.grossUsdc, 1)
    assert.equal(row!.shareUsdc, 0.7)
    const today = new Date().toISOString().slice(0, 10)
    await assert.rejects(async () => store.recordPayout({ appId: 'blog', throughDay: today, ref: '0x1' }))

    // Move the clock forward so today's earnings become a past day.
    const RealDate = Date
    const later = RealDate.now() + 20 * 864e5
    globalThis.Date = class extends RealDate {
      constructor(...args: unknown[]) {
        super(...((args.length ? args : [later]) as [number]))
      }
      static override now() {
        return later
      }
    } as DateConstructor
    try {
      const paid = await store.recordPayout({ appId: 'blog', throughDay: today, ref: '0xPAY' })
      assert.ok(paid.ok)
      assert.equal(paid.payout.amountUsdc, 0.7)
      assert.equal(paid.payout.wallet, WALLET_B)
      assert.deepEqual(await store.recordPayout({ appId: 'blog', throughDay: today, ref: '0xpay' }), { ok: false, reason: 'duplicate_ref' })
      assert.deepEqual(await store.recordPayout({ appId: 'blog', throughDay: today, ref: '0x2' }), { ok: false, reason: 'nothing_owed' })
      // Paid money cannot be reversed.
      assert.deepEqual(await store.reverseEarnings({ appId: 'blog', fromDay: today, throughDay: today }), { reversedShareUsdc: 0, refundedUsdc: 0 })
    } finally {
      globalThis.Date = RealDate
    }
  },

  async 'reversing earnings refunds the advertiser'(store) {
    await seed(store, { appIds: ['blog'], bidType: 'cpc', bidUsdc: 1 })
    await store.savePublisher(publisher)
    await click(store, await impression(store, { appId: 'blog' }))
    const day = new Date().toISOString().slice(0, 10)
    const RealDate = Date
    const later = RealDate.now() + 2 * 864e5
    globalThis.Date = class extends RealDate {
      constructor(...args: unknown[]) {
        super(...((args.length ? args : [later]) as [number]))
      }
      static override now() {
        return later
      }
    } as DateConstructor
    try {
      assert.deepEqual(await store.reverseEarnings({ appId: 'blog', fromDay: day, throughDay: day }), { reversedShareUsdc: 0.7, refundedUsdc: 1 })
      assert.equal(await balance(store), 10)
      assert.equal(await spent(store), 0)
      assert.equal((await store.listEarnings('blog'))[0]!.status, 'reversed')
    } finally {
      globalThis.Date = RealDate
    }
  },
}

const adapters = {
  memory: () => ({ store: createMemoryAdsStore(), done: () => undefined }),
  sqlite: () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ads-store-'))
    return {
      store: createSqliteAdsStore(path.join(dir, 't.sqlite')),
      done: () => fs.rmSync(dir, { recursive: true, force: true }),
    }
  },
}

let failed = 0
for (const [adapter, open] of Object.entries(adapters)) {
  for (const [name, run] of Object.entries(cases)) {
    const { store, done } = open()
    try {
      await run(store)
      console.log(`ok  ${adapter}: ${name}`)
    } catch (error) {
      failed++
      console.error(`FAIL ${adapter}: ${name}`)
      console.error(error)
    } finally {
      await store.close?.()
      done()
    }
  }
}

// An existing database keeps counting what it already billed.
{
  const { createRequire } = await import('node:module')
  const Database = createRequire(import.meta.url)('better-sqlite3') as typeof import('better-sqlite3')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ads-migrate-'))
  const file = path.join(dir, 't.sqlite')
  const old = new Database(file)
  old.exec(`CREATE TABLE impressions (id TEXT PRIMARY KEY, app_id TEXT NOT NULL, placement TEXT NOT NULL,
    campaign_id TEXT NOT NULL, creative_id TEXT NOT NULL, at TEXT NOT NULL, billed_usdc NUMERIC NOT NULL DEFAULT 0);
    INSERT INTO impressions VALUES ('i', 'demo', 'sidebar', 'c', 'cr', '2026-01-01T00:00:00.000Z', 0.005);`)
  old.close()
  for (let open = 0; open < 2; open++) {
    const store = createSqliteAdsStore(file)
    assert.equal((await store.stats({})).byApp[0]!.impressions, 1)
    await store.close?.()
  }
  fs.rmSync(dir, { recursive: true, force: true })
  console.log('ok  sqlite: upgrades an older database')
}

if (failed) {
  console.error(`\n${failed} store tests failed`)
  process.exit(1)
}
console.log('\nstore contract OK')
