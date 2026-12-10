/**
 * Creative review, hosted images, publisher approval, holds and payouts.
 * Run: node --import tsx apps/api/src/review-publishers.test.ts
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import Database from 'better-sqlite3'
import { Hono } from 'hono'
import { createSqliteAdsStore } from 'taffy-ads/store/sqlite'
import type { Creative, Publisher } from 'taffy-ads/core'

process.env.NODE_ENV = 'test'
process.env.ADMIN_SECRET = 'test-admin-secret-16'
process.env.AUTH_ALLOW_HEADER_USER = '1'
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ads-review-'))

const { authMiddleware } = await import('./auth.js')
const { createExtraRoutes } = await import('./routes/index.js')

const ADVERTISER = '0x' + 'a'.repeat(40)
const PUBLISHER = '0x' + 'b'.repeat(40)
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])
const asAdmin = { 'x-admin-secret': 'test-admin-secret-16' }
const asAdvertiser = { 'x-wallet-address': ADVERTISER }
const asPublisher = { 'x-wallet-address': PUBLISHER }

function setup(image: Buffer = PNG) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ads-review-'))
  const store = createSqliteAdsStore(path.join(dir, 't.sqlite'))
  const app = new Hono()
  app.use('*', authMiddleware)
  app.route(
    '/',
    createExtraRoutes({
      store,
      config: {
        defaultAppId: 'demo',
        publisherAppIds: ['demo'],
        minCpmUsdc: 0.5,
        minCpcUsdc: 0.01,
      },
      mediaDir: path.join(dir, 'media'),
      fetchImage: async () => new Response(new Uint8Array(image)),
      rateLimiter: () => true,
    }),
  )
  const send = async (
    method: string,
    url: string,
    headers: Record<string, string>,
    body?: object,
  ) => {
    const res = await app.request(url, {
      method,
      headers: { 'Content-Type': 'application/json', ...headers },
      body: body ? JSON.stringify(body) : undefined,
    })
    return { status: res.status, body: (await res.json()) as any }
  }

  async function paidCreative(appIds = ['demo']) {
    await store.upsertAdvertiser(ADVERTISER)
    await store.creditAdvertiser(ADVERTISER, 10)
    const campaign = await send('POST', '/v1/advertiser/campaigns', asAdvertiser, {
      name: 'Launch',
      status: 'active',
      appIds,
      placements: ['sidebar'],
      bidType: 'cpc',
      bidUsdc: 1,
    })
    assert.equal(campaign.status, 201, JSON.stringify(campaign.body))
    const created = await send('POST', '/v1/advertiser/creatives', asAdvertiser, {
      campaignId: campaign.body.campaign.id,
      placement: 'sidebar',
      title: 'Hello',
      href: 'https://advertiser.example',
      imageUrl: 'https://cdn.example/ad.png',
    })
    return created.body.creative as Creative
  }
  const pending = async () =>
    (await send('GET', '/v1/admin/creatives', asAdmin)).body.creatives as (Creative & {
      revision: string
    })[]
  const review = (id: string, revision: string, decision = 'approved') =>
    send('POST', `/v1/admin/creatives/${id}/review`, asAdmin, { decision, revision })

  /** Make everything earned so far look `days` old. */
  const age = (days: number) => {
    const db = new Database(path.join(dir, 't.sqlite'))
    const day = new Date(Date.now() - days * 864e5).toISOString().slice(0, 10)
    db.prepare('UPDATE earnings SET day = ?').run(day)
    db.close()
    return day
  }

  return { app, store, send, paidCreative, pending, review, age }
}

const cases: Record<string, () => Promise<void>> = {
  async 'paid ads wait for review, then serve a hosted image'() {
    const { app, store, paidCreative, pending, review } = setup()
    const creative = await paidCreative()
    assert.equal(creative.reviewStatus, 'pending')
    assert.equal((await store.listEligibleCreatives('demo', 'sidebar')).length, 0)

    const [item] = await pending()
    const approved = await review(item!.id, item!.revision)
    assert.equal(approved.status, 200, JSON.stringify(approved.body))
    const imageUrl = approved.body.creative.imageUrl as string
    assert.match(imageUrl, /^\/v1\/media\/[a-f0-9]{64}\.png$/)
    assert.equal((await store.listEligibleCreatives('demo', 'sidebar')).length, 1)
    const served = await app.request(imageUrl)
    assert.equal(served.headers.get('content-type'), 'image/png')
    assert.equal((await app.request('/v1/media/..%2F..%2Ft.sqlite')).status, 404)
  },

  async 'editing an approved ad sends it back to review'() {
    const { send, paidCreative, pending, review } = setup()
    const creative = await paidCreative()
    const [item] = await pending()
    const approved = (await review(item!.id, item!.revision)).body.creative as Creative
    const url = `/v1/advertiser/creatives/${creative.id}`

    const same = await send('PATCH', url, asAdvertiser, { weight: 2, imageUrl: approved.imageUrl })
    assert.equal(same.body.creative.reviewStatus, 'approved')
    const edited = await send('PATCH', url, asAdvertiser, { href: 'https://elsewhere.example' })
    assert.equal(edited.body.creative.reviewStatus, 'pending')
    assert.equal((await send('PATCH', url, asAdvertiser, { href: 'http://plain.example' })).status, 400)
  },

  async 'approval cannot cover an edit the reviewer did not see'() {
    const { send, paidCreative, pending, review } = setup()
    const creative = await paidCreative()
    const [item] = await pending()
    await send('PATCH', `/v1/advertiser/creatives/${creative.id}`, asAdvertiser, { title: 'Swapped' })
    assert.equal((await review(item!.id, item!.revision)).status, 409)
  },

  async 'files that are not images are refused'() {
    const { paidCreative, pending, review } = setup(Buffer.from('<svg onload=alert(1)>'))
    await paidCreative()
    const [item] = await pending()
    assert.equal((await review(item!.id, item!.revision)).status, 400)
    assert.equal((await pending()).length, 1)
  },

  async 'publishers need approval; earnings are held, then paid once'() {
    const { store, send, paidCreative, pending, review, age } = setup()
    const application = { appId: 'blog', name: 'Blog', origins: ['https://blog.example'] }
    assert.equal((await send('POST', '/v1/publisher/apply', {}, application)).status, 401)
    assert.equal(
      (await send('POST', '/v1/publisher/apply', asPublisher, { ...application, appId: 'demo' })).status,
      409,
    )
    const applied = await send('POST', '/v1/publisher/apply', asPublisher, application)
    assert.equal(applied.body.publisher.status, 'pending')
    assert.equal((await send('POST', '/v1/publisher/apply', asAdvertiser, application)).status, 409)
    assert.equal((await send('PATCH', '/v1/admin/publishers/blog', asPublisher, { status: 'approved' })).status, 403)
    // Approving a pending request must name the sites the admin saw.
    assert.equal((await send('PATCH', '/v1/admin/publishers/blog', asAdmin, { status: 'approved' })).status, 400)
    await send('PATCH', '/v1/admin/publishers/blog', asAdmin, {
      status: 'approved',
      origins: application.origins,
    })
    assert.equal(
      (await send('POST', '/v1/publisher/apply', asPublisher, application)).status,
      409,
      'an approved app cannot re-apply to change its own origins',
    )

    const creative = await paidCreative(['blog'])
    const [item] = await pending()
    await review(item!.id, item!.revision)
    const bill = async (id: string) => {
      await store.recordImpression({
        id,
        appId: 'blog',
        placement: 'sidebar',
        campaignId: creative.campaignId,
        creativeId: creative.id,
        at: new Date().toISOString(),
        billedUsdc: 0,
        visitorKey: id,
      })
      const result = await store.settleClick({
        impressionId: id,
        click: { id: `clk_${id}` },
        visitorKey: id,
        minAgeMs: 0,
        dailyCap: 1,
      })
      assert.ok(result.ok, JSON.stringify(result))
    }
    await bill('imp_old')
    const oldDay = age(30)
    await bill('imp_new')

    const me = await send('GET', '/v1/publisher/me', asPublisher)
    const mine = me.body.publishers[0] as Publisher & { payableUsdc: number; earnings: unknown[] }
    assert.equal(mine.earnings.length, 2)
    assert.equal(mine.payableUsdc, 0.7, 'only the day past the hold')

    const ref = '0x' + 'ee'.repeat(32)
    const pay = (throughDay: string) =>
      send('POST', '/v1/admin/publishers/blog/payouts', asAdmin, { throughDay, ref })
    assert.equal((await pay(new Date().toISOString().slice(0, 10))).status, 400)
    const paid = await pay(oldDay)
    assert.equal(paid.body.payout.amountUsdc, 0.7)
    assert.equal((await pay(oldDay)).status, 409)
  },
}

let failed = 0
for (const [name, run] of Object.entries(cases)) {
  try {
    await run()
    console.log(`ok  ${name}`)
  } catch (error) {
    failed++
    console.error(`FAIL ${name}`)
    console.error(error)
  }
}
if (failed) process.exit(1)
console.log(`review-publishers.test.ts: all ${Object.keys(cases).length} passed`)
