/**
 * SDK integration tests: typed client, Web Crypto signing,
 * Web-Standard Fetch handler, signed publisher proxy, and Web Component embed.
 * Run: node --import tsx packages/ads/src/client/client.test.ts
 */
import assert from 'node:assert/strict'
import { createTaffyClient, encodeBase64Utf8, TaffyApiError } from './index.js'
import {
  signPublisherRequest,
  verifyPublisherSignature,
} from '../crypto/index.js'
import {
  createMemoryAdsStore,
  createTaffyHandler,
  createTaffyProxyHandler,
} from '../server/index.js'
import { normalizePlacement } from '../core/types.js'
import { WALLET_A, baseCampaign, baseCreative } from '../store/test-helpers.js'

/** Billing ignores automated callers, so look like a browser. */
function asBrowser(input: RequestInfo | URL, init?: RequestInit): Request {
  const request = new Request(input, init)
  request.headers.set('user-agent', 'Mozilla/5.0 (Macintosh) Safari/605')
  return request
}

const cases: { name: string; run: () => Promise<void> }[] = []
function test(name: string, run: () => Promise<void>) {
  cases.push({ name, run })
}

test('normalizePlacement preserves legacy aliases and custom placements', async () => {
  assert.equal(normalizePlacement('sidebar_strip'), 'sidebar')
  assert.equal(normalizePlacement('discover_card'), 'native_feed')
  assert.equal(normalizePlacement('chat_banner'), 'llm_thinking')
  assert.equal(normalizePlacement('hero_banner'), 'hero_banner')
  assert.equal(normalizePlacement('Hero-Slot_2'), 'hero-slot_2')
  assert.equal(normalizePlacement('invalid space!'), 'native_feed')
  assert.equal(
    normalizePlacement('unknown', ['sidebar', 'hero_banner']),
    'sidebar',
  )
})

test('Web Crypto publisher HMAC sign & verify round-trip', async () => {
  const secret = 'publisher-secret-at-least-16'
  const signed = await signPublisherRequest({
    secret,
    appId: 'MyApp',
    placement: 'hero_banner',
  })
  assert.equal(signed.headers['x-ads-publisher-timestamp'], signed.timestamp)
  assert.equal(signed.headers['x-ads-publisher-signature'], signed.signature)

  const ok = await verifyPublisherSignature({
    secret,
    appId: 'myapp',
    placement: 'hero_banner',
    timestamp: signed.timestamp,
    signature: signed.signature,
  })
  assert.equal(ok, true)

  const badSecret = await verifyPublisherSignature({
    secret: 'wrong-secret-0000000',
    appId: 'myapp',
    placement: 'hero_banner',
    timestamp: signed.timestamp,
    signature: signed.signature,
  })
  assert.equal(badSecret, false)

  const expired = await verifyPublisherSignature({
    secret,
    appId: 'myapp',
    placement: 'hero_banner',
    timestamp: signed.timestamp,
    signature: signed.signature,
    nowMs: Date.now() + 10 * 60_000,
  })
  assert.equal(expired, false)
})

test('encodeBase64Utf8 handles Unicode without Node Buffer', async () => {
  const input = '{"hello":"taffy 🍬"}'
  const encoded = encodeBase64Utf8(input)
  assert.equal(Buffer.from(encoded, 'base64').toString('utf8'), input)
})

test('createTaffyHandler + createTaffyClient end-to-end with signed serve, custom placement, and embed.js', async () => {
  const secret = 'server-side-hmac-secret-1234'
  const store = createMemoryAdsStore()
  await store.upsertAdvertiser(WALLET_A)
  await store.creditAdvertiser(WALLET_A, 10)
  const camp = await store.saveCampaign(
    baseCampaign({
      id: 'camp_sdk_1',
      advertiserWallet: WALLET_A,
      appIds: ['demo'],
      placements: ['hero_banner'],
      bidType: 'cpc',
      bidUsdc: 0.25,
    }),
  )
  await store.saveCreative(
    baseCreative({
      id: 'cr_sdk_1',
      campaignId: camp.id,
      placement: 'hero_banner',
      title: 'SDK Ad',
      href: 'https://example.com/sdk',
    }),
  )

  const handler = createTaffyHandler({
    store,
    basePath: '/api/ads',
    corsOrigins: ['https://app.example.com'],
    config: {
      defaultAppId: 'demo',
      publisherAppIds: ['demo'],
      placements: ['sidebar', 'native_feed', 'llm_thinking', 'hero_banner'],
      minCpmUsdc: 0.5,
      minCpcUsdc: 0.01,
      publisherSecrets: { demo: secret },
      publisherSignatureRequired: true,
      minClickMs: 0,
    },
  })

  const customFetch: typeof fetch = (input, init) =>
    handler(asBrowser(input, init))

  // Unsigned client gets 401 TaffyApiError
  const unsignedClient = createTaffyClient({
    baseUrl: 'http://localhost/api/ads',
    appId: 'demo',
    fetchImpl: customFetch,
  })
  await assert.rejects(
    () => unsignedClient.ads.serve({ placement: 'hero_banner' }),
    (err: unknown) => err instanceof TaffyApiError && err.status === 401,
  )

  // Signed client serves & clicks cleanly
  const signedClient = createTaffyClient({
    baseUrl: 'http://localhost/api/ads',
    appId: 'demo',
    publisherSecret: secret,
    fetchImpl: customFetch,
  })

  const cfg = await signedClient.ads.config()
  assert.equal(cfg.publisherSignatureRequired, true)
  assert.equal(cfg.placements.includes('hero_banner'), true)

  const served = await signedClient.ads.serve({ placement: 'hero_banner' })
  assert.ok(served.creative, 'expected served creative')
  assert.equal(served.creative.id, 'cr_sdk_1')
  assert.equal(typeof served.impressionId, 'string')

  const clicked = await signedClient.ads.click({
    creativeId: 'cr_sdk_1',
    placement: 'hero_banner',
    impressionId: served.impressionId,
  })
  assert.equal(clicked.ok, true)
  assert.equal(clicked.billedUsdc, 0.25)

  // Embed script endpoint is served from core router
  const embedRes = await handler(
    new Request('http://localhost/api/ads/v1/embed.js'),
  )
  assert.equal(embedRes.status, 200)
  const js = await embedRes.text()
  assert.equal(js.includes('taffy-ad'), true)
})

test('createTaffyProxyHandler signs browser serve requests server-side', async () => {
  const secret = 'proxy-secret-for-demo-app-99'
  const store = createMemoryAdsStore()
  await store.saveCampaign(
    baseCampaign({
      id: 'camp_proxy_house',
      advertiserWallet: 'house',
      house: true,
      appIds: ['demo'],
      placements: ['sidebar'],
    }),
  )
  await store.saveCreative(
    baseCreative({
      id: 'cr_proxy_house',
      campaignId: 'camp_proxy_house',
      placement: 'sidebar',
      title: 'Signed Proxy Ad',
      href: 'https://example.com/proxy',
    }),
  )

  const upstreamHandler = createTaffyHandler({
    store,
    basePath: '/api/ads',
    config: {
      defaultAppId: 'demo',
      publisherAppIds: ['demo'],
      minCpmUsdc: 0.5,
      minCpcUsdc: 0.01,
      publisherSecrets: { demo: secret },
      publisherSignatureRequired: true,
    },
  })

  const proxyHandler = createTaffyProxyHandler({
    upstreamBaseUrl: 'http://upstream.local/api/ads',
    appId: 'demo',
    publisherSecret: secret,
    getClientIp: () => '203.0.113.7',
    basePath: '/api/taffy',
    fetchImpl: (input, init) => upstreamHandler(new Request(input, init)),
  })

  // Browser calls proxy without any secret
  const browserClient = createTaffyClient({
    baseUrl: 'http://browser.local/api/taffy',
    appId: 'demo',
    fetchImpl: (input, init) => proxyHandler(new Request(input, init)),
  })
  const served = await browserClient.ads.serve({ placement: 'sidebar' })
  assert.ok(served.creative, 'expected proxied creative')
  assert.equal(served.creative.id, 'cr_proxy_house')

  const clicked = await browserClient.ads.click({
    creativeId: 'cr_proxy_house',
    placement: 'sidebar',
    impressionId: served.impressionId,
  })
  assert.equal(clicked.ok, true)
})

let failed = 0
for (const c of cases) {
  try {
    await c.run()
    console.log(`ok  ${c.name}`)
  } catch (e) {
    failed++
    console.error(`FAIL ${c.name}`)
    console.error(e)
  }
}
if (failed) process.exit(1)
console.log(`\nsdk client & server tests OK (${cases.length})`)
