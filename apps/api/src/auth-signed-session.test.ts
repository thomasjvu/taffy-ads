/**
 * Signed wallet sessions: personal_sign challenge + header-only policy.
 * Run: npx tsx apps/api/src/auth-signed-session.test.ts
 */
import { privateKeyToAccount } from 'viem/accounts'
import { Hono } from 'hono'
import {
  createAuthChallenge,
  peekAuthChallenge,
  consumeAuthChallenge,
  verifyAuthSignature,
} from './auth-challenge.js'
import {
  createSession,
  getUserFromRequest,
  headerOnlyAuthAllowed,
  type AdsAuthUser,
} from './auth.js'
import { createExtraRoutes } from './routes/index.js'
import type { AdsStore } from 'taffy-ads/store'
import type { AdNetworkConfig } from 'taffy-ads/core'


const account = privateKeyToAccount(
  '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80',
)
const address = account.address.toLowerCase()

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg)
}

// ── Unit: challenge + good signature ───────────────────────────────────
{
  const challenge = await createAuthChallenge(address)
  assert(challenge.nonce, 'nonce present')
  assert(challenge.message.includes(address), 'message includes address')
  assert(challenge.message.includes(challenge.nonce), 'message includes nonce')
  assert(challenge.message.includes('Issued At:'), 'message has issued at')

  const sig = await account.signMessage({ message: challenge.message })
  const ok = await verifyAuthSignature({
    address,
    message: challenge.message,
    signature: sig,
  })
  assert(ok, 'good signature verifies')

  const peeked = await peekAuthChallenge({
    address,
    nonce: challenge.nonce,
    message: challenge.message,
  })
  assert(peeked?.nonce === challenge.nonce, 'peek finds challenge')
  await consumeAuthChallenge(challenge.nonce)
  assert(
    !await peekAuthChallenge({ address, nonce: challenge.nonce }),
    'consumed challenge gone',
  )
}

// ── Unit: bad signature ────────────────────────────────────────────────
{
  const challenge = await createAuthChallenge(address)
  const badOk = await verifyAuthSignature({
    address,
    message: challenge.message,
    signature:
      '0x' +
      '11'.repeat(65), // wrong length/format may fail; also try random
  })
  // Either false or throws handled → false
  assert(badOk === false, 'random signature fails verify')

  // Valid sig over wrong message
  const other = await account.signMessage({ message: 'not the challenge' })
  const wrongMsg = await verifyAuthSignature({
    address,
    message: challenge.message,
    signature: other,
  })
  assert(wrongMsg === false, 'sig over wrong message fails')
}

// ── HTTP: good signature → session 200; bad → 401 ──────────────────────
{
  const upserted: string[] = []
  const store = {
    upsertAdvertiser: async (wallet: string) => {
      upserted.push(wallet)
      return {
        wallet,
        balanceUsdc: 0,
        createdAt: new Date().toISOString(),
      }
    },
  } as unknown as AdsStore

  const config: AdNetworkConfig = {
    defaultAppId: 'demo',
    publisherAppIds: ['demo'],
    minCpmUsdc: 0.5,
    minCpcUsdc: 0.01,
  }

  const extra = createExtraRoutes({ store, config })
  const app = new Hono<{ Variables: { user: AdsAuthUser | null } }>()
  app.use('*', async (c, next) => {
    c.set('user', null)
    await next()
  })
  app.route('/', extra)

  const chRes = await app.request('/v1/auth/challenge', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ address }),
  })
  assert(chRes.status === 200, `challenge status ${chRes.status}`)
  const ch = (await chRes.json()) as {
    nonce: string
    message: string
    expiresAt: string
  }

  const signature = await account.signMessage({ message: ch.message })
  const okRes = await app.request('/v1/auth/session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      address,
      signature,
      nonce: ch.nonce,
      message: ch.message,
    }),
  })
  assert(okRes.status === 200, `session good status ${okRes.status}`)
  const okBody = (await okRes.json()) as {
    user: { address: string }
    auth: string
  }
  assert(
    okBody.user.address.toLowerCase() === address,
    'session user address',
  )
  assert(okBody.auth === 'personal_sign', 'auth method personal_sign')
  assert(upserted.includes(address), 'advertiser upserted')
  const setCookie = okRes.headers.get('set-cookie') ?? ''
  assert(setCookie.toLowerCase().includes('session') || setCookie.length > 0, 'set-cookie present')

  // Replay same nonce → 401
  const replay = await app.request('/v1/auth/session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      address,
      signature,
      nonce: ch.nonce,
      message: ch.message,
    }),
  })
  assert(replay.status === 401, `replay status ${replay.status}`)

  // Bad signature → 401
  const ch2Res = await app.request('/v1/auth/challenge', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ address }),
  })
  const ch2 = (await ch2Res.json()) as { nonce: string; message: string }
  const badRes = await app.request('/v1/auth/session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      address,
      signature: await account.signMessage({ message: 'wrong' }),
      nonce: ch2.nonce,
      message: ch2.message,
    }),
  })
  assert(badRes.status === 401, `bad sig status ${badRes.status}`)

  // Missing signature → 401
  const ch3 = await createAuthChallenge(address)
  const missRes = await app.request('/v1/auth/session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ address, nonce: ch3.nonce }),
  })
  assert(missRes.status === 401, `missing sig status ${missRes.status}`)
}

// ── Header-only rejected in production ─────────────────────────────────
{
  const prevNodeEnv = process.env.NODE_ENV
  const prevAllow = process.env.AUTH_ALLOW_HEADER_USER

  const probe = new Hono()
  probe.get('/probe', async (c) => {
    const user = await getUserFromRequest(c)
    return c.json({
      user: user
        ? { address: user.address, authVia: user.authVia ?? null }
        : null,
    })
  })

  process.env.NODE_ENV = 'production'
  delete process.env.AUTH_ALLOW_HEADER_USER
  assert(headerOnlyAuthAllowed() === false, 'prod: header-only off')
  const prodRes = await probe.request('/probe', {
    headers: { 'x-wallet-address': address },
  })
  assert(prodRes.status === 200, 'prod probe ok')
  const prodBody = (await prodRes.json()) as { user: AdsAuthUser | null }
  assert(prodBody.user === null, 'prod: bare header → null user')

  process.env.NODE_ENV = 'development'
  process.env.AUTH_ALLOW_HEADER_USER = '1'
  assert(headerOnlyAuthAllowed() === true, 'dev+flag: header-only on')
  const devRes = await probe.request('/probe', {
    headers: { 'x-wallet-address': address },
  })
  const devBody = (await devRes.json()) as {
    user: { address: string; authVia: string | null } | null
  }
  assert(
    devBody.user !== null &&
      devBody.user.address === address &&
      devBody.user.authVia === 'header',
    'dev+flag: header user',
  )

  process.env.NODE_ENV = 'development'
  delete process.env.AUTH_ALLOW_HEADER_USER
  assert(headerOnlyAuthAllowed() === false, 'dev no flag: header-only off')
  const noFlagRes = await probe.request('/probe', {
    headers: { 'x-wallet-address': address },
  })
  const noFlagBody = (await noFlagRes.json()) as { user: unknown }
  assert(noFlagBody.user === null, 'dev no flag: null user')

  // Session mint helper still works
  const token = await createSession({
    address,
    chainId: 8453,
    authVia: 'session',
  })
  assert(typeof token === 'string' && token.startsWith('tok_'), 'session token')

  process.env.NODE_ENV = prevNodeEnv
  if (prevAllow === undefined) delete process.env.AUTH_ALLOW_HEADER_USER
  else process.env.AUTH_ALLOW_HEADER_USER = prevAllow
}

console.log('auth-signed-session.test.ts: all passed')
