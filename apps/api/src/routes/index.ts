/**
 * Auth, payments, advertiser and admin routes — mounted under /api/ads,
 * ahead of the SDK router.
 */
import path from 'node:path'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import type { AdNetworkConfig } from 'taffy-ads/core'
import type { AdsStore } from 'taffy-ads/store'
import type { ImageFetch } from '../creative-review.js'
import { createMemoryOrderBook, type OrderBook } from '../orders.js'
import { adminRoutes } from './admin.js'
import { apiKeyRoutes } from './api-keys.js'
import { authRoutes } from './auth.js'
import { campaignRoutes } from './campaigns.js'
import type { Env, RateLimiter, RouteDeps } from './context.js'
import { creativeRoutes } from './creatives.js'
import { discoveryRoutes } from './discovery.js'
import { allowPublicWrite } from './memory-rate-limit.js'
import { paymentRoutes } from './payments.js'
import { publisherRoutes } from './publishers.js'
import { waitlistRoutes } from './waitlist.js'

export type { ExtraVars } from './context.js'

export function createExtraRoutes(args: {
  store: AdsStore
  config: AdNetworkConfig
  orders?: OrderBook
  mediaDir?: string
  fetchImage?: ImageFetch
  rateLimiter?: RateLimiter
}): Hono<Env> {
  const deps: RouteDeps = {
    store: args.store,
    config: args.config,
    orders: args.orders ?? createMemoryOrderBook(),
    mediaDir:
      args.mediaDir ??
      path.join(process.env.DATA_DIR ?? path.join(process.cwd(), 'data'), 'media'),
    fetchImage: args.fetchImage,
    rateLimiter: args.rateLimiter ?? allowPublicWrite,
  }
  const r = new Hono<Env>()
  // Everything this API accepts is a few kilobytes of JSON.
  r.use('*', bodyLimit({ maxSize: 64 * 1024 }))
  for (const routes of [
    publisherRoutes,
    authRoutes,
    discoveryRoutes,
    paymentRoutes,
    waitlistRoutes,
    campaignRoutes,
    creativeRoutes,
    apiKeyRoutes,
    adminRoutes,
  ]) {
    r.route('/', routes(deps))
  }
  return r
}
