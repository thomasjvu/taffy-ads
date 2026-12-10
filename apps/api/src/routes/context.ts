/** Types and auth guards shared by the route modules. */
import type { AdNetworkConfig } from 'taffy-ads/core'
import type { AdsStore } from 'taffy-ads/store'
import {
  canReadAdvertiser,
  canWriteAdvertiser,
  isAdminRequest,
  type AdsAuthUser,
} from '../auth.js'
import type { ImageFetch } from '../creative-review.js'
import type { OrderBook } from '../orders.js'

export type ExtraVars = { user: AdsAuthUser | null; clientIp?: string }
export type Env = { Variables: ExtraVars }

export type RateLimiter = (
  key: string,
  limit: number,
  windowMs: number,
) => boolean | Promise<boolean>

export interface RouteDeps {
  store: AdsStore
  config: AdNetworkConfig
  rateLimiter: RateLimiter
  orders: OrderBook
  /** Where approved creative images are stored. */
  mediaDir: string
  fetchImage?: ImageFetch
}

function denied(status: 401 | 403, error: string): Response {
  return new Response(JSON.stringify({ error }), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

type UserContext = { get: (k: 'user') => AdsAuthUser | null }

export function requireUser(c: UserContext): AdsAuthUser | Response {
  return c.get('user') ?? denied(401, 'auth required')
}

/** Mutating advertiser routes: session/header (no scope) or scope=advertiser. */
export function requireAdvertiserWrite(c: UserContext): AdsAuthUser | Response {
  const u = requireUser(c)
  if (u instanceof Response) return u
  return canWriteAdvertiser(u) ? u : denied(403, 'insufficient scope')
}

/** Read advertiser routes: session/header, read, or advertiser scope. */
export function requireAdvertiserRead(c: UserContext): AdsAuthUser | Response {
  const u = requireUser(c)
  if (u instanceof Response) return u
  return canReadAdvertiser(u) ? u : denied(403, 'insufficient scope')
}

type AdminContext = UserContext & {
  req: { header: (n: string) => string | undefined }
}

export async function requireAdmin(c: AdminContext): Promise<true | Response> {
  return (await isAdminRequest(c as never)) ? true : denied(403, 'admin only')
}
