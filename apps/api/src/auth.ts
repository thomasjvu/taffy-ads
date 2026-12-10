/**
 * Wallet identity via signed session cookie, API key, or (dev-only) header.
 * Session mint requires personal_sign over a server challenge (see auth-challenge).
 * Admin mutations require ADMIN_SECRET (wallet allowlist alone is not enough).
 */
import type { Context, Next } from 'hono'
import { getCookie, setCookie, deleteCookie } from 'hono/cookie'
import { createHash, randomUUID, timingSafeEqual } from 'node:crypto'
import { paymentNetwork } from './chain.js'
import { extractApiKeyFromHeaders, resolveApiKey } from './api-keys.js'
import { getSharedStateStore } from './shared-state.js'

const SESSION_HOURS = 24 * 7

function cookieName() {
  return process.env.SESSION_COOKIE_NAME?.trim() || 'ads_session'
}

export type ApiKeyScope = 'advertiser' | 'publisher' | 'read'

export type AdsAuthUser = {
  address: string
  chainId: number
  /** Present when auth is via API key; session/header act as full advertiser. */
  scope?: ApiKeyScope
  authVia?: 'session' | 'api-key' | 'header'
}

function hashToken(token: string) {
  return createHash('sha256').update(token).digest('hex')
}

function normalizeAddress(raw: string | undefined | null): string | null {
  if (!raw) return null
  const a = raw.trim().toLowerCase()
  if (!/^0x[a-f0-9]{40}$/.test(a)) return null
  return a
}

/** Public-safe user shape (no scope/authVia for JSON responses). */
export function publicUser(
  user: AdsAuthUser | null,
): { address: string; chainId: number } | null {
  if (!user) return null
  return { address: user.address, chainId: user.chainId }
}

export async function createSession(user: AdsAuthUser): Promise<string> {
  const token = `tok_${randomUUID().replace(/-/g, '')}`
  await getSharedStateStore().putSession(hashToken(token), {
    address: user.address,
    chainId: user.chainId,
    expiresAt: Date.now() + SESSION_HOURS * 3600_000,
  })
  return token
}

export function setSessionCookie(c: Context, token: string) {
  setCookie(c, cookieName(), token, {
    httpOnly: true,
    sameSite: 'Lax',
    path: '/',
    maxAge: SESSION_HOURS * 3600,
    secure: process.env.NODE_ENV === 'production',
  })
}

export function clearSessionCookie(c: Context) {
  deleteCookie(c, cookieName(), { path: '/' })
}

/**
 * SameSite=Lax still sends cookies from sibling subdomains, so a write that
 * names another origin must not ride on the session.
 */
function fromOurPages(c: Context): boolean {
  if (c.req.method === 'GET' || c.req.method === 'HEAD') return true
  const origin = c.req.header('origin')
  if (!origin) return true
  const allowed = (process.env.CORS_ORIGINS ?? '').split(',').map((s) => s.trim())
  if (allowed.includes(origin)) return true
  try {
    return new URL(origin).host === (c.req.header('host') ?? new URL(c.req.url).host)
  } catch {
    return false
  }
}

export async function getUserFromRequest(c: Context): Promise<AdsAuthUser | null> {
  const headerAddr = normalizeAddress(c.req.header('x-wallet-address'))
  const token = fromOurPages(c) ? getCookie(c, cookieName()) : undefined

  if (token) {
    const shared = getSharedStateStore()
    const key = hashToken(token)
    const row = await shared.getSession(key)
    if (row && row.expiresAt >= Date.now()) {
      // The session is authoritative. Reject a mismatched wallet header.
      if (headerAddr && headerAddr !== row.address) return null
      return { address: row.address, chainId: row.chainId, authVia: 'session' }
    }
    if (row) await shared.deleteSession(key)
  }

  // Agent API key → bind the user to the key's wallet and scope.
  const apiKey = await resolveApiKey(extractApiKeyFromHeaders((n) => c.req.header(n)))
  if (apiKey) {
    if (headerAddr && headerAddr !== apiKey.wallet) return null
    return {
      address: apiKey.wallet,
      chainId: paymentNetwork().chain.id,
      scope: apiKey.scope,
      authVia: 'api-key',
    }
  }

  // Header-only x-wallet-address: never in production; dev only with explicit flag.
  if (headerAddr && headerOnlyAuthAllowed()) {
    return { address: headerAddr, chainId: paymentNetwork().chain.id, authVia: 'header' }
  }
  return null
}

/**
 * Bare `x-wallet-address` without session/API key.
 * Production: always off. Non-prod: only when AUTH_ALLOW_HEADER_USER=1.
 */
export function headerOnlyAuthAllowed(): boolean {
  if (process.env.NODE_ENV === 'production') return false
  return process.env.AUTH_ALLOW_HEADER_USER === '1'
}

export async function destroySession(c: Context): Promise<void> {
  const token = getCookie(c, cookieName())
  if (token) await getSharedStateStore().deleteSession(hashToken(token))
  clearSessionCookie(c)
}

export async function authMiddleware(c: Context, next: Next) {
  c.set('user', await getUserFromRequest(c))
  await next()
}

export function isAdminWallet(address: string): boolean {
  const list = (process.env.ADMIN_WALLETS ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
  return list.includes(address.toLowerCase())
}

export function adminSecretOk(c: Context): boolean {
  const secret = process.env.ADMIN_SECRET ?? ''
  if (!secret || secret.length < 16) return false
  const header = c.req.header('x-admin-secret') ?? ''
  if (header.length !== secret.length) return false
  try {
    return timingSafeEqual(Buffer.from(header), Buffer.from(secret))
  } catch {
    return false
  }
}

/**
 * Admin if secret matches.
 * Wallet allowlist only when ADMIN_SECRET is completely unset (local dev).
 * Non-empty but short ADMIN_SECRET is a misconfiguration — never fall through
 * to wallet allowlist.
 */
export async function isAdminRequest(c: Context): Promise<boolean> {
  if (adminSecretOk(c)) return true
  const secret = process.env.ADMIN_SECRET ?? ''
  // Non-empty secret (including a short misconfiguration): wallet path closed.
  if (secret.length > 0) return false
  const user = c.get('user') ?? (await getUserFromRequest(c))
  return Boolean(user && isAdminWallet(user.address))
}

/** Session/header (no scope) or scope advertiser may mutate advertiser resources. */
export function canWriteAdvertiser(user: AdsAuthUser): boolean {
  return user.scope === undefined || user.scope === 'advertiser'
}

/** Session/header, read, or advertiser scope may read advertiser resources. */
export function canReadAdvertiser(user: AdsAuthUser): boolean {
  return (
    user.scope === undefined ||
    user.scope === 'advertiser' ||
    user.scope === 'read'
  )
}
