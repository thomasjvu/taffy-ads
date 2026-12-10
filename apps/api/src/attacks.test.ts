// Attacks on the real route handlers that once worked. Each must stay blocked.
import fs from 'node:fs'
import os from 'node:os'
import { Hono } from 'hono'
import path from 'node:path'
import { privateKeyToAccount, generatePrivateKey } from 'viem/accounts'
import { createAdsStore } from 'taffy-ads/store'
import { createAdsService } from 'taffy-ads/hono'
import { authMiddleware } from './auth.js'
import { createExtraRoutes } from './routes/index.js'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ads-attacks-'))
process.env.DATA_DIR = dir
process.env.ADMIN_SECRET = 'attack-test-admin-secret'
const ADMIN = { 'x-admin-secret': process.env.ADMIN_SECRET }
const UA = 'Mozilla/5.0 (Macintosh) AppleWebKit/537.36 Chrome/140.0 Safari/537.36'
const config = {
  defaultAppId: 'demo', publisherAppIds: ['demo'], minCpmUsdc: 0.5, minCpcUsdc: 0.01,
  trustProxy: true, minViewMs: 0, minClickMs: 0,
}
process.env.TRUST_PROXY = '1'
const imageFetches: string[] = []
let n = 0

function world() {
  const file = path.join(dir, `w${++n}.sqlite`)
  const store = createAdsStore({ adapter: 'sqlite', sqlitePath: file })
  const app = new Hono<any>()
  app.use('*', authMiddleware)
  app.route('/', createExtraRoutes({
    store, config, mediaDir: path.join(dir, 'media'),
    fetchImage: async (u) => { imageFetches.push(u); return new Response(Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a,0])) },
  }))
  app.route('/', createAdsService({ config, store }).router)
  const call = async (method: string, url: string, body?: unknown, headers: Record<string,string> = {}) => {
    const res = await app.request(url, {
      method,
      headers: { 'content-type': 'application/json', 'user-agent': UA, ...headers },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    })
    const text = await res.text()
    let json: any = {}
    try { json = JSON.parse(text) } catch {}
    return { status: res.status, json, headers: res.headers }
  }
  return { store, app, call }
}
type W = ReturnType<typeof world>

let ipSeq = 0
async function signIn(w: W) {
  const account = privateKeyToAccount(generatePrivateKey())
  const ip = { 'x-forwarded-for': `198.51.100.${++ipSeq}` }
  const ch = await w.call('POST', '/v1/auth/challenge', { address: account.address }, ip)
  const signature = await account.signMessage({ message: ch.json.message })
  const s = await w.call('POST', '/v1/auth/session', { address: account.address, signature, nonce: ch.json.nonce }, ip)
  const cookie = s.headers.get('set-cookie')!.split(';')[0]!
  return { account, wallet: account.address.toLowerCase(), headers: { cookie } as Record<string,string> }
}

let failed = 0
async function check(name: string, attack: () => Promise<[boolean, string]>) {
  try {
    const [hole, detail] = await attack()
    if (hole) failed++
    console.log(`${hole ? 'FAIL' : 'ok '} ${name} — ${detail}`)
  } catch (e) {
    failed++
    console.log(`FAIL ${name} —`, e)
  }
}

async function advertiser(w: W, creative: Record<string, unknown> = {}) {
  const adv = await signIn(w)
  const camp = await w.call('POST', '/v1/advertiser/campaigns', { name: 'c', status: 'active', appIds: ['demo'], placements: ['sidebar', 'llm_thinking'], bidType: 'cpc', bidUsdc: 1 }, adv.headers)
  const cr = await w.call('POST', '/v1/advertiser/creatives', { campaignId: camp.json.campaign.id, placement: 'sidebar', title: 't', href: 'https://example.com', ...creative }, adv.headers)
  await w.store.creditAdvertiser(adv.wallet, 1000)
  return { ...adv, campaign: camp.json.campaign, creative: cr.json.creative }
}
async function review(w: W, id: string, decision: string) {
  const list = await w.call('GET', '/v1/admin/creatives', undefined, ADMIN)
  const item = list.json.creatives.find((c: any) => c.id === id)
  const { creativeRevision } = await import('./creative-review.js')
  const revision = item?.revision ?? creativeRevision((await w.store.getCreative(id))!)
  return w.call('POST', `/v1/admin/creatives/${id}/review`, { decision, revision }, ADMIN)
}

for (const [label, url] of [['leading space', ' https://tracker.example/p.png'], ['uppercase scheme', 'HTTPS://tracker.example/p.png']] as const) {
  await check(`approved ad keeps an advertiser-hosted image (${label})`, async () => {
    const w = world(), a = await advertiser(w)
    await w.call('PATCH', `/v1/advertiser/creatives/${a.creative.id}`, { imageUrl: url }, a.headers)
    await review(w, a.creative.id, 'approved')
    const served = await w.call('GET', '/v1/serve?appId=demo&placement=sidebar')
    const img = served.json.creative?.imageUrl ?? ''
    return [img.includes('tracker.example'), `served imageUrl ${JSON.stringify(img.slice(0, 40))}`]
  })
}

await check('visitor caps bypassed with a made-up X-Forwarded-For', async () => {
  const w = world(), a = await advertiser(w)
  await review(w, a.creative.id, 'approved')
  for (let i = 0; i < 20; i++) {
    // What nginx or Cloudflare send when they append the real address.
    const h = { 'x-forwarded-for': `10.9.${i}.1, 203.0.113.77` }
    const ad = await w.call('GET', '/v1/serve?appId=demo&placement=sidebar', undefined, h)
    await w.call('POST', '/v1/click', { impressionId: ad.json.impressionId }, h)
  }
  const spent = (await w.store.getCampaign(a.campaign.id))!.spentUsdc
  return [spent > 1, `one machine billed $${spent} of clicks (cap is $1)`]
})

await check('rate limit bypassed by rotating inside one IPv6 /64', async () => {
  const w = world()
  let ok = 0
  for (let i = 1; i <= 60; i++) {
    const r = await w.call('POST', '/v1/auth/challenge', { address: '0x' + 'd'.repeat(40) }, { 'x-forwarded-for': `2001:db8:1:2::${i.toString(16)}` })
    if (r.status === 200) ok++
  }
  return [ok > 20, `${ok} of 60 requests allowed (limit is 20)`]
})

await check('rejected ad restored by a slow edit request', async () => {
  const w = world(), a = await advertiser(w)
  await review(w, a.creative.id, 'approved')
  let finish!: () => void
  const stream = new ReadableStream({ start(c) { finish = () => { c.enqueue(new TextEncoder().encode('{}')); c.close() } } })
  const slow = w.app.request(new Request(`http://localhost/v1/advertiser/creatives/${a.creative.id}`, { method: 'PATCH', headers: { 'content-type': 'application/json', ...a.headers }, body: stream, duplex: 'half' } as any))
  await new Promise((r) => setTimeout(r, 100))
  await review(w, a.creative.id, 'rejected')
  finish()
  await slow
  const status = (await w.store.getCreative(a.creative.id))!.reviewStatus
  return [status === 'approved', `status after takedown: ${status}`]
})

await check('approved ad moved to the chat waiting line without review', async () => {
  const w = world(), a = await advertiser(w)
  await review(w, a.creative.id, 'approved')
  await w.call('PATCH', `/v1/advertiser/creatives/${a.creative.id}`, { placement: 'llm_thinking' }, a.headers)
  const c = (await w.store.getCreative(a.creative.id))!
  return [c.placement === 'llm_thinking' && c.reviewStatus === 'approved', `${c.placement}, ${c.reviewStatus}`]
})

await check('another site on the same domain acts with your session', async () => {
  const w = world(), a = await signIn(w)
  const r = await w.call('POST', '/v1/advertiser/api-keys', '{"scope":"advertiser"}', { ...a.headers, origin: 'https://evil.example.test', 'content-type': 'text/plain' })
  return [r.status === 201, `HTTP ${r.status} for a plain-text POST from another origin`]
})

await check('publisher swaps its sites after the admin looked', async () => {
  const w = world(), p = await signIn(w)
  const apply = (o: string) => w.call('POST', '/v1/publisher/apply', { appId: 'shady', name: 'Shady', origins: [o] }, p.headers)
  await apply('https://nice.example')
  const seen = (await w.call('GET', '/v1/admin/publishers', undefined, ADMIN)).json.publishers[0].origins
  await apply('https://other.example')
  const r = await w.call('PATCH', '/v1/admin/publishers/shady', { status: 'approved', origins: seen }, ADMIN)
  const pub = (await w.store.getPublisher('shady'))!
  return [pub.status === 'approved' && pub.origins[0] !== seen[0], `HTTP ${r.status}; ${pub.status} with ${pub.origins[0]}`]
})

await check('very large request body is read into memory', async () => {
  const w = world()
  const r = await w.call('POST', '/v1/view', JSON.stringify({ impressionId: 'x', pad: 'a'.repeat(20_000_000) }))
  return [r.status !== 413, `HTTP ${r.status} for a 20 MB body`]
})

// Controls: the honest versions of the same actions must still work.
await check('still works: own-page session write and approval', async () => {
  const w = world(), a = await signIn(w), p = await signIn(w)
  const key = await w.call('POST', '/v1/advertiser/api-keys', { scope: 'advertiser' }, { ...a.headers, origin: 'http://localhost', host: 'localhost' })
  await w.call('POST', '/v1/publisher/apply', { appId: 'good', name: 'G', origins: ['https://nice.example'] }, p.headers)
  const ok = await w.call('PATCH', '/v1/admin/publishers/good', { status: 'approved', origins: ['https://nice.example'] }, ADMIN)
  return [!(key.status === 201 && ok.status === 200), `key ${key.status}, approval ${ok.status}`]
})

fs.rmSync(dir, { recursive: true, force: true })
if (failed) process.exit(1)
console.log('attacks.test.ts: all passed')
process.exit(0)
