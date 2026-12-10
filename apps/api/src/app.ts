/** The HTTP application: security headers, CORS, health, API and public pages. */
import fs from 'node:fs'
import path from 'node:path'
import { getConnInfo } from '@hono/node-server/conninfo'
import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { createAdsService, isPublicAdPath } from 'taffy-ads/hono'
import type { AdsStore } from 'taffy-ads/store'
import { authMiddleware, getUserFromRequest, type AdsAuthUser } from './auth.js'
import type { ServerConfig } from './config.js'
import type { OrderBook } from './orders.js'
import { createExtraRoutes } from './routes/index.js'
import { settlementAdapterId } from './settlement.js'
import type { SharedStateStore } from './shared-state.js'
import { siteConfig } from './site.js'
import { version } from './version.js'
import { mountWeb } from './web.js'

type AppVars = { user: AdsAuthUser | null; clientIp: string }

export function createApp(deps: {
  root: string
  config: ServerConfig
  store: AdsStore
  sharedState: SharedStateStore
  orders: OrderBook
}) {
  const { root, config, store, sharedState } = deps
  const { isProd, dataDir, corsOrigins } = config
  const rateLimiter = (key: string, limit: number, windowMs: number) =>
    sharedState.allowRateLimit(key, limit, windowMs)

  const ads = createAdsService({
    config: config.ads,
    store,
    getUser: async (c) => getUserFromRequest(c),
    rateLimiter,
  })
  const extra = createExtraRoutes({
    store,
    config: config.ads,
    orders: deps.orders,
    mediaDir: path.join(dataDir, 'media'),
    rateLimiter,
  })

  const app = new Hono<{ Variables: AppVars }>()

  // Peer IP for rate limits, from the socket and never from request headers.
  // The router prefers X-Forwarded-For only when TRUST_PROXY is set.
  app.use('*', async (c, next) => {
    let peer = 'unknown'
    try {
      peer = getConnInfo(c).remote.address || 'unknown'
    } catch {
      /* request() tests and non-Node adapters have no connection */
    }
    c.set('clientIp', peer)
    await next()
  })

  app.use('*', async (c, next) => {
    await next()
    c.header('X-Content-Type-Options', 'nosniff')
    c.header('Referrer-Policy', 'strict-origin-when-cross-origin')
    c.header('Permissions-Policy', 'camera=(), geolocation=(), microphone=()')
    if (isProd) {
      c.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains')
    }
  })

  const consoleCors = cors({
    origin: (origin) => {
      if (!origin) return corsOrigins[0] ?? '*'
      if (corsOrigins.includes(origin)) return origin
      return corsOrigins[0] ?? ''
    },
    // Same-origin web needs cookies; publishers use credentials:omit on serve/click
    credentials: true,
    allowMethods: ['GET', 'POST', 'PATCH', 'OPTIONS'],
    allowHeaders: [
      'Content-Type',
      'Authorization',
      'x-admin-secret',
      'x-wallet-address',
      'x-api-key',
      'x-402-payment',
      'X-402-Payment',
      'PAYMENT-SIGNATURE',
      'Idempotency-Key',
      'x-ads-publisher-timestamp',
      'x-ads-publisher-signature',
    ],
    exposeHeaders: ['PAYMENT-REQUIRED'],
  })
  // Publisher endpoints answer any site without credentials; the router handles them.
  app.use('*', (c, next) => (isPublicAdPath(c.req.path) ? next() : consoleCors(c, next)))

  app.use('/api/*', authMiddleware)

  app.get('/api/health', (c) => {
    let settlementAdapter = 'unknown'
    try {
      settlementAdapter = settlementAdapterId()
    } catch {
      /* reported by boot */
    }
    return c.json({
      ok: true,
      service: siteConfig().name,
      version,
      settlementAdapter,
      storeAdapter: config.storeAdapter,
      publishers: config.ads.publisherAppIds,
      agent: '/api/ads/v1/agent',
      openapi: '/api/openapi.json',
    })
  })

  app.get('/api/ready', async (c) => {
    try {
      if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true })
      const probe = path.join(dataDir, `.ready-${process.pid}`)
      fs.writeFileSync(probe, 'ok', 'utf8')
      fs.unlinkSync(probe)
      await store.ping()
      await sharedState.ping()
      return c.json({ ok: true })
    } catch (e) {
      const detail = e instanceof Error ? e.message : String(e)
      return c.json({ ok: false, reason: 'data', detail }, 503)
    }
  })

  // Host routes (auth, payments, CRUD, admin) come first so they take precedence.
  app.route('/api/ads', extra)
  app.route('/api/ads', ads.router)

  mountWeb(app, { root, appIds: () => config.ads.publisherAppIds })

  return app
}
