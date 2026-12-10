/**
 * API key scope validation + race-safe store.
 * Run: npx tsx apps/api/src/api-keys.test.ts
 */
import { Hono } from 'hono'
import {
  createApiKey,
  isValidApiKeyScope,
  listApiKeys,
  revokeApiKey,
} from './api-keys.js'
import { createExtraRoutes } from './routes/index.js'
import type { AdsStore } from 'taffy-ads/store'
import type { AdNetworkConfig } from 'taffy-ads/core'
import type { AdsAuthUser } from './auth.js'

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg)
}

const prevDataDir = process.env.DATA_DIR
process.env.DATA_DIR = `/tmp/taffy-api-keys-test-${Date.now()}`

const wallet = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'

// ── Unit: scope validator ──────────────────────────────────────────────
{
  assert(isValidApiKeyScope('advertiser'), 'advertiser ok')
  assert(isValidApiKeyScope('publisher'), 'publisher ok')
  assert(isValidApiKeyScope('read'), 'read ok')
  assert(!isValidApiKeyScope('admin'), 'admin invalid')
  assert(!isValidApiKeyScope(''), 'empty invalid')
  assert(!isValidApiKeyScope(null), 'null invalid')
}

// ── Unit: createApiKey rejects invalid scope ───────────────────────────
{
  let threw = false
  try {
    await createApiKey({ wallet, scope: 'admin' })
  } catch (e) {
    threw = e instanceof Error && e.message === 'invalid scope'
  }
  assert(threw, 'createApiKey throws invalid scope')
}

// ── Unit: parallel creates both persist ────────────────────────────────
{
  const [a, b] = await Promise.all([
    createApiKey({ wallet, scope: 'advertiser' }),
    createApiKey({ wallet, scope: 'read' }),
  ])
  assert(a.record.id !== b.record.id, 'distinct key ids')
  const listed = await listApiKeys(wallet)
  const ids = new Set(listed.map((k) => k.id))
  assert(ids.has(a.record.id), 'key a listed')
  assert(ids.has(b.record.id), 'key b listed')

  const revoked = await revokeApiKey(a.record.id, wallet)
  assert(revoked, 'revoke a')
  const after = (await listApiKeys(wallet)).find((k) => k.id === a.record.id)
  assert(after?.revokedAt, 'a has revokedAt')
}

// ── HTTP: invalid scope → 400 ──────────────────────────────────────────
{
  const store = {
    upsertAdvertiser: async () => ({
      wallet,
      balanceUsdc: 0,
      createdAt: new Date().toISOString(),
    }),
  } as unknown as AdsStore
  const config: AdNetworkConfig = {
    defaultAppId: 'demo',
    publisherAppIds: ['demo'],
    minCpmUsdc: 0.5,
    minCpcUsdc: 0.01,
  }
  const user: AdsAuthUser = {
    address: wallet,
    chainId: 4663,
    authVia: 'session',
  }
  const extra = createExtraRoutes({ store, config })
  const app = new Hono<{ Variables: { user: AdsAuthUser | null } }>()
  app.use('*', async (c, next) => {
    c.set('user', user)
    await next()
  })
  app.route('/', extra)

  const bad = await app.request('/v1/advertiser/api-keys', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ scope: 'admin' }),
  })
  assert(bad.status === 400, `invalid scope status ${bad.status}`)
  const badBody = (await bad.json()) as { error: string }
  assert(badBody.error === 'invalid scope', 'error body')

  const good = await app.request('/v1/advertiser/api-keys', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ scope: 'publisher' }),
  })
  assert(good.status === 201, `valid scope status ${good.status}`)
  const goodBody = (await good.json()) as { key: { scope: string }; secret: string }
  assert(goodBody.key.scope === 'publisher', 'publisher scope saved')
  assert(goodBody.secret.startsWith('sk_ads_'), 'secret returned')
}

if (prevDataDir === undefined) delete process.env.DATA_DIR
else process.env.DATA_DIR = prevDataDir

console.log('api-keys.test.ts: all passed')
