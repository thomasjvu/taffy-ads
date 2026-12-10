/** Wallet sign-in: personal_sign challenge, then a session cookie. */
import { Hono } from 'hono'
import { clientIpForRateLimit } from 'taffy-ads/hono'
import {
  createSession,
  destroySession,
  isAdminRequest,
  isAdminWallet,
  publicUser,
  setSessionCookie,
  type AdsAuthUser,
} from '../auth.js'
import {
  consumeAuthChallenge,
  createAuthChallenge,
  normalizeWalletAddress,
  peekAuthChallenge,
  verifyAuthSignature,
} from '../auth-challenge.js'
import { paymentNetwork } from '../chain.js'
import type { Env, RouteDeps } from './context.js'

export function authRoutes({ store, rateLimiter }: RouteDeps): Hono<Env> {
  const r = new Hono<Env>()

  /** Issue one-time nonce + message for wallet personal_sign. */
  r.post('/v1/auth/challenge', async (c) => {
    const ip = clientIpForRateLimit(c)
    if (!(await rateLimiter(`auth-challenge:${ip}`, 20, 60_000))) {
      return c.json({ error: 'rate limited' }, 429)
    }
    const body = await c.req.json().catch(() => ({}))
    const fromBody = String((body as { address?: string })?.address ?? '')
    const address = normalizeWalletAddress(
      c.req.header('x-wallet-address') || fromBody,
    )
    if (!address) {
      return c.json({ error: 'valid address required' }, 400)
    }
    try {
      const challenge = await createAuthChallenge(address)
      return c.json(challenge)
    } catch (e) {
      return c.json(
        { error: e instanceof Error ? e.message : 'challenge failed' },
        400,
      )
    }
  })

  /**
   * Mint session after verifying personal_sign over server challenge.
   * Body: { address, signature, nonce? } or { address, signature, message? }
   */
  r.post('/v1/auth/session', async (c) => {
    const ip = clientIpForRateLimit(c)
    if (!(await rateLimiter(`auth-session:${ip}`, 20, 60_000))) {
      return c.json({ error: 'rate limited' }, 429)
    }
    const body = (await c.req.json().catch(() => ({}))) as {
      address?: string
      signature?: string
      nonce?: string
      message?: string
    }
    const address = normalizeWalletAddress(
      body.address || c.req.header('x-wallet-address'),
    )
    const signature = String(body.signature ?? '').trim()
    if (!address) {
      return c.json({ error: 'valid address required' }, 400)
    }
    if (!signature) {
      return c.json({ error: 'signature required' }, 401)
    }

    const challenge = await peekAuthChallenge({
      address,
      nonce: body.nonce,
      message: body.message,
    })
    if (!challenge) {
      return c.json({ error: 'invalid or expired challenge' }, 401)
    }

    const ok = await verifyAuthSignature({
      address: challenge.address,
      message: challenge.message,
      signature,
    })
    if (!ok) {
      return c.json({ error: 'invalid signature' }, 401)
    }

    // Consume only after a valid signature (one-time use).
    if (!(await consumeAuthChallenge(challenge.nonce))) {
      return c.json({ error: 'challenge already used' }, 401)
    }

    const user: AdsAuthUser = {
      address: challenge.address,
      chainId: paymentNetwork().chain.id,
      authVia: 'session',
    }
    const token = await createSession(user)
    setSessionCookie(c, token)
    await store.upsertAdvertiser(challenge.address)
    return c.json({
      user: publicUser(user),
      isAdmin: (await isAdminRequest(c)) || isAdminWallet(challenge.address),
      auth: 'personal_sign',
    })
  })

  r.post('/v1/auth/logout', async (c) => {
    await destroySession(c)
    return c.json({ ok: true })
  })

  r.get('/v1/auth/me', async (c) => {
    const user = c.get('user')
    const admin =
      (await isAdminRequest(c)) || Boolean(user && isAdminWallet(user.address))
    return c.json({
      user: publicUser(user),
      isAdmin: admin,
      auth: 'personal_sign',
    })
  })

  return r
}
