/**
 * Publisher API: what bills, what does not, and who may call.
 * Run: node --import tsx packages/ads/src/hono/router.test.ts
 */
import assert from 'node:assert/strict'
import type { AdNetworkConfig, Campaign, Publisher, ServePayload } from '../core/types.js'
import { signPublisherRequest } from '../crypto/index.js'
import { createMemoryAdsStore } from '../store/memory.js'
import { WALLET_A, WALLET_B, baseCampaign, baseCreative } from '../store/test-helpers.js'
import { createTaffyHandler, createTaffyProxyHandler } from '../server/index.js'
import { clientIpForRateLimit, isPublicAdPath, visitorNetwork } from './router.js'

const SECRET = 'publisher-secret-1234'
const BROWSER = 'Mozilla/5.0 (Macintosh) Safari/605'
const config: AdNetworkConfig = {
  defaultAppId: 'demo',
  publisherAppIds: ['demo'],
  minCpmUsdc: 0.01,
  minCpcUsdc: 0.01,
  minViewMs: 0,
  minClickMs: 0,
  trustProxy: true,
}

// The rate limiter is process-wide, so every case gets its own default visitor.
let visitors = 0

async function setup(
  extra: Partial<AdNetworkConfig> = {},
  campaign: Partial<Campaign> = {},
) {
  const store = createMemoryAdsStore()
  await store.creditAdvertiser(WALLET_A, 10)
  await store.saveCampaign(
    baseCampaign({
      id: 'camp',
      advertiserWallet: WALLET_A,
      appIds: ['*'],
      ...campaign,
    }),
  )
  await store.saveCreative(
    baseCreative({ id: 'cr', campaignId: 'camp', href: 'https://advertiser.example/offer' }),
  )
  const handler = createTaffyHandler({ store, config: { ...config, ...extra } })

  const defaultIp = `192.0.2.${++visitors}`
  const request = (
    path: string,
    init: { ip?: string; headers?: Record<string, string>; body?: object; method?: string } = {},
  ) =>
    handler(
      new Request(`http://ads.example${path}`, {
        method: init.method ?? (init.body ? 'POST' : 'GET'),
        headers: {
          'user-agent': BROWSER,
          'x-forwarded-for': init.ip ?? defaultIp,
          ...init.headers,
        },
        body: init.body ? JSON.stringify(init.body) : undefined,
      }),
    )
  const serve = async (init: Parameters<typeof request>[1] = {}, appId = 'demo') => {
    const response = await request(`/v1/serve?appId=${appId}&placement=sidebar`, init)
    return { status: response.status, ad: (await response.json()) as ServePayload, response }
  }
  const spent = async () => (await store.getCampaign('camp'))!.spentUsdc
  return { store, handler, request, serve, spent }
}

const blog: Publisher = {
  appId: 'blog',
  name: 'Blog',
  wallet: WALLET_B,
  status: 'approved',
  revShareBps: 7000,
  origins: ['https://blog.example'],
  createdAt: new Date().toISOString(),
}

const cases: Record<string, () => Promise<void>> = {
  async 'serving bills nothing; viewing bills once'() {
    const { request, serve, spent } = await setup()
    const { ad } = await serve()
    assert.equal(await spent(), 0)
    for (let i = 0; i < 3; i++) await request('/v1/view', { body: { impressionId: ad.impressionId } })
    assert.equal(await spent(), 0.005)
  },

  async 'a view too soon after serve does not bill'() {
    const { request, serve, spent } = await setup({ minViewMs: undefined })
    const { ad } = await serve()
    await request('/v1/view', { body: { impressionId: ad.impressionId } })
    assert.equal(await spent(), 0)
  },

  async 'an impression only bills for the visitor it was served to'() {
    const { request, serve, spent } = await setup()
    const { ad } = await serve()
    await request('/v1/view', { ip: '198.51.100.9', body: { impressionId: ad.impressionId } })
    assert.equal(await spent(), 0)
  },

  async 'bots and prefetches never bill'() {
    const { request, serve, spent } = await setup({}, { bidType: 'cpc', bidUsdc: 0.25 })
    const automated: Record<string, string>[] = [
      { 'user-agent': 'curl/8.1' },
      { 'user-agent': '' },
      { 'sec-purpose': 'prefetch' },
    ]
    for (const headers of automated) {
      const { ad } = await serve({ headers })
      const response = await request(`/v1/r/${ad.impressionId}`, { headers })
      assert.equal(response.status, 302)
    }
    assert.equal(await spent(), 0)
  },

  async 'one source cannot drain a CPC campaign'() {
    const { request, serve, spent } = await setup({}, { bidType: 'cpc', bidUsdc: 0.25 })
    for (let i = 0; i < 100; i++) {
      const { ad } = await serve()
      if (ad.creative) await request(`/v1/r/${ad.impressionId}`)
    }
    assert.equal(await spent(), 0.25)
  },

  async 'one source cannot drain a CPM campaign'() {
    const { request, serve, spent } = await setup()
    for (let i = 0; i < 100; i++) {
      const { ad } = await serve()
      if (ad.creative) await request('/v1/view', { body: { impressionId: ad.impressionId } })
    }
    assert.equal(await spent(), 0.025)
  },

  async 'the click link redirects, and POST /v1/click needs an impression'() {
    const { request, serve, spent } = await setup({}, { bidType: 'cpc', bidUsdc: 0.25 })
    const { ad } = await serve()
    const head = await request(`/v1/r/${ad.impressionId}`, { method: 'HEAD' })
    assert.equal(head.status, 302)
    assert.equal(await spent(), 0)
    const click = await request(`/v1/r/${ad.impressionId}`)
    assert.equal(click.headers.get('location'), 'https://advertiser.example/offer')
    assert.equal(await spent(), 0.25)
    assert.equal((await request('/v1/click', { body: { creativeId: 'cr' } })).status, 400)
    assert.equal((await request('/v1/r/imp_nope')).status, 404)
  },

  async 'an ad pulled from review stops redirecting'() {
    const { store, request, serve } = await setup()
    const { ad } = await serve()
    await store.saveCreative({ ...(await store.getCreative('cr'))!, reviewStatus: 'pending' })
    assert.equal((await request(`/v1/r/${ad.impressionId}`)).status, 410)
    assert.equal((await serve()).ad.creative, null)
  },

  async 'browser serves are limited to registered origins'() {
    const { serve } = await setup({ publisherOrigins: { demo: ['https://demo.example'] } })
    assert.equal((await serve({ headers: { origin: 'https://demo.example' } })).status, 200)
    assert.equal((await serve({ headers: { origin: 'https://evil.example' } })).status, 403)
    assert.equal((await serve()).status, 403)
    assert.equal((await serve({ headers: { 'sec-fetch-site': 'same-origin' } })).status, 200)
  },

  async 'signatures are accepted, forged ones refused'() {
    const { serve } = await setup({ publisherSecrets: { demo: SECRET } })
    assert.equal((await serve()).status, 401)
    const signed = await signPublisherRequest({ secret: SECRET, appId: 'demo', placement: 'sidebar' })
    assert.equal((await serve({ headers: signed.headers })).status, 200)
    const forged = { ...signed.headers, 'x-taffy-client-ip': '10.9.9.9' }
    assert.equal((await serve({ headers: forged })).status, 401)
  },

  async 'a first-party proxy forwards the visitor, end to end'() {
    const { handler, spent } = await setup(
      { publisherSecrets: { demo: SECRET }, publisherSignatureRequired: true },
      { bidType: 'cpc', bidUsdc: 0.25 },
    )
    const proxy = createTaffyProxyHandler({
      upstreamBaseUrl: 'http://ads.example',
      appId: 'demo',
      publisherSecret: SECRET,
      getClientIp: (request) => request.headers.get('x-visitor') ?? undefined,
      fetchImpl: (input, init) => handler(new Request(input as string, init)),
    })
    const visit = async (visitor: string) => {
      const headers = { 'x-visitor': visitor, 'user-agent': BROWSER }
      const served = (await (await proxy(new Request('http://site/v1/serve?placement=sidebar', { headers }))).json()) as ServePayload
      const click = await proxy(new Request(`http://site/v1/r/${served.impressionId}`, { headers }))
      assert.equal(click.headers.get('location'), 'https://advertiser.example/offer')
    }
    await visit('203.0.113.10')
    await visit('203.0.113.10')
    await visit('203.0.113.11')
    assert.equal(await spent(), 0.5, 'one billed click per forwarded visitor')
  },

  async 'a third-party publisher cannot invent visitors by signing IPs'() {
    const { store, serve, request, spent } = await setup(
      { publisherSecrets: { blog: SECRET } },
      { bidType: 'cpc', bidUsdc: 0.25 },
    )
    await store.savePublisher(blog)
    for (let i = 0; i < 5; i++) {
      const sign = (action: string) =>
        signPublisherRequest({ secret: SECRET, appId: 'blog', placement: action, clientIp: `10.0.0.${i}` })
      const { ad } = await serve({ headers: (await sign('sidebar')).headers }, 'blog')
      await request(`/v1/r/${ad.impressionId}`, { headers: (await sign('click')).headers })
    }
    assert.equal(await spent(), 0.25)
  },

  async 'publishers serve only once approved'() {
    const { store, serve } = await setup()
    const headers = { origin: 'https://blog.example' }
    assert.equal((await serve({ headers }, 'blog')).status, 400)
    await store.savePublisher({ ...blog, status: 'pending' })
    assert.equal((await serve({ headers }, 'blog')).status, 400)
    await store.savePublisher(blog)
    assert.equal((await serve({ headers }, 'blog')).status, 200)
    await store.savePublisher({ ...blog, status: 'suspended' })
    assert.equal((await serve({ headers }, 'blog')).status, 400)
  },

  async 'the publisher API answers any origin without credentials'() {
    const { request } = await setup()
    const preflight = await request('/v1/view', { method: 'OPTIONS' })
    assert.equal(preflight.headers.get('access-control-allow-origin'), '*')
    assert.equal(preflight.headers.get('access-control-allow-credentials'), null)
    assert.ok(isPublicAdPath('/api/ads/v1/r/imp_1'))
    assert.ok(!isPublicAdPath('/api/ads/v1/advertiser/me'))
    const script = await (await request('/v1/embed.js')).text()
    new Function(script)
    assert.ok(script.includes('/v1/view'))
  },

  async 'client IP and visitor grouping'() {
    const req = { header: (name: string) => (name === 'x-forwarded-for' ? '1.2.3.4, 10.0.0.1' : undefined) }
    // The proxy appends on the right; the left entry is whatever the client sent.
    assert.equal(clientIpForRateLimit({ req }, { trustProxy: true }), '10.0.0.1')
    const before = process.env.TRUST_PROXY
    process.env.TRUST_PROXY = '2'
    assert.equal(clientIpForRateLimit({ req }), '1.2.3.4')
    if (before === undefined) delete process.env.TRUST_PROXY
    else process.env.TRUST_PROXY = before
    assert.equal(clientIpForRateLimit({ req, get: () => '10.1.2.3' }, { trustProxy: false }), '10.1.2.3')
    assert.equal(visitorNetwork('2001:db8:1:2:aaaa::1'), visitorNetwork('2001:0db8:0001:0002::ffff'))
    assert.equal(visitorNetwork('::ffff:203.0.113.5'), '203.0.113.5')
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
if (failed) {
  console.error(`\n${failed} router tests failed`)
  process.exit(1)
}
console.log('\nrouter OK')
