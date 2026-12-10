import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import type { Context, MiddlewareHandler } from 'hono'
import { nanoid } from 'nanoid'
import {
  BUILTIN_PLACEMENTS,
  normalizePlacement,
  type AdNetworkConfig,
  type AdPlacement,
  type Campaign,
  type Creative,
  type Publisher,
  type ServePayload,
} from '../core/types.js'
import {
  CLIENT_IP_HEADER,
  PUBLISHER_SIGNATURE_HEADER,
  PUBLISHER_TIMESTAMP_HEADER,
  hmacSha256Hex,
  verifyPublisherSignature,
} from '../crypto/index.js'
import { adEmbedScript } from '../embed/script.js'
import type { AdsStore } from '../store/types.js'

export type AdsUser = {
  address: string
  /** API key scope; missing = session/header (full advertiser). */
  scope?: 'advertiser' | 'publisher' | 'read'
} | null

export type AdsRouterDeps = {
  config: AdNetworkConfig
  store: AdsStore
  getUser?: (c: Context) => AdsUser | Promise<AdsUser>
  /** Optional durable/shared limiter supplied by the host application. */
  rateLimiter?: (
    key: string,
    limit: number,
    windowMs: number,
  ) => boolean | Promise<boolean>
}

/** Context shape used for rate-limit IP resolution. */
export type ClientIpSource = {
  req: { header: (n: string) => string | undefined }
  /** Optional: set by host from socket remoteAddress (never from client headers). */
  get?: (key: 'clientIp') => string | undefined
}

export type ClientIpOptions = {
  /** Override `process.env.TRUST_PROXY` explicitly for embedded/edge hosts. */
  trustProxy?: boolean
}

function readEnv(key: string): string | undefined {
  return typeof process !== 'undefined' ? process.env?.[key] : undefined
}

/**
 * Client IP for rate limits.
 * - `trustProxy` or `TRUST_PROXY`: the XFF hop our proxy appended, else x-real-ip
 * - Else: host-provided peer via c.get('clientIp')
 * - `ADS_RATE_LIMIT_TEST_XFF=1`: honor XFF for tests only
 * - Else: 'unknown'
 */
export function clientIpForRateLimit(
  c: ClientIpSource,
  opts?: ClientIpOptions,
): string {
  const trust =
    opts?.trustProxy !== undefined
      ? opts.trustProxy
      : /^(true|[1-9])$/i.test(readEnv('TRUST_PROXY')?.trim() ?? '')
  if (trust) {
    // Each proxy appends the address it saw, so count from the right: anything
    // further left was written by the client. TRUST_PROXY=2 means two proxies.
    const chain = (c.req.header('x-forwarded-for') ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
    const hops = Math.max(1, Math.floor(Number(readEnv('TRUST_PROXY'))) || 1)
    const forwarded = chain[Math.max(0, chain.length - hops)]
    if (forwarded) return visitorNetwork(forwarded)
    const real = c.req.header('x-real-ip')?.trim()
    if (real) return visitorNetwork(real)
  }
  // Prefer host-provided peer (never from client-controlled headers when !trust)
  const fromCtx = typeof c.get === 'function' ? c.get('clientIp') : undefined
  if (fromCtx && fromCtx.length > 0) return visitorNetwork(fromCtx)
  // Test escape hatch: only when explicitly allowed (keep off in production)
  if (readEnv('ADS_RATE_LIMIT_TEST_XFF') === '1') {
    const xff = c.req.header('x-forwarded-for')?.split(',')[0]?.trim()
    if (xff) return visitorNetwork(xff)
  }
  return 'unknown'
}

function canReadAdvertiserScope(user: NonNullable<AdsUser>): boolean {
  return (
    user.scope === undefined ||
    user.scope === 'advertiser' ||
    user.scope === 'read'
  )
}

export type AdsService = {
  router: Hono
  /** Web-Standard Fetch handler (`(request: Request) => Response | Promise<Response>`). */
  fetch: Hono['fetch']
  store: AdsStore
  config: AdNetworkConfig
}

/**
 * Whether a path is part of the credential-free publisher API. Hosts that add
 * their own CORS middleware should skip it for these.
 */
export function isPublicAdPath(pathname: string): boolean {
  return /\/v1\/(serve|view|click|config|embed\.js|r\/[^/]+|media\/[^/]+)$/.test(pathname)
}

const publicCors: MiddlewareHandler = async (c, next) => {
  const headers = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': `Content-Type, ${PUBLISHER_TIMESTAMP_HEADER}, ${PUBLISHER_SIGNATURE_HEADER}`,
  }
  if (c.req.method === 'OPTIONS') return c.body(null, 204, headers)
  await next()
  for (const [name, value] of Object.entries(headers)) c.res.headers.set(name, value)
}

const AUTOMATED_AGENT =
  /bot\b|crawl|spider|slurp|headless|lighthouse|facebookexternalhit|curl\/|wget\/|python-requests|httpclient/i

/** Cheap filter for traffic that must never bill. Not a fraud detector. */
function isAutomated(c: Context): boolean {
  const agent = c.req.header('user-agent') ?? ''
  const purpose = c.req.header('sec-purpose') ?? c.req.header('purpose') ?? ''
  return !agent || AUTOMATED_AGENT.test(agent) || purpose.includes('prefetch')
}

/** IPv6 users hold a whole /64, so caps apply to the prefix. */
export function visitorNetwork(ip: string): string {
  if (!ip.includes(':') || ip.includes('.')) return ip.replace(/^::ffff:/i, '')
  const [head = '', tail = ''] = ip.toLowerCase().split('::')
  const left = head ? head.split(':') : []
  const right = tail ? tail.split(':') : []
  const groups = ip.includes('::')
    ? [...left, ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right]
    : left
  return groups
    .slice(0, 4)
    .map((g) => g.replace(/^0+(?=.)/, ''))
    .join(':')
}

type Source = { ip: string; signed: boolean }

export function createAdsService(deps: AdsRouterDeps): AdsService {
  const router = new Hono()
  const { store, config } = deps
  const rateLimiter =
    deps.rateLimiter ??
    ((key: string, limit: number, windowMs: number) =>
      allowAdsWrite(key, limit, windowMs))
  const allowedPlacements: AdPlacement[] = config.placements?.length
    ? config.placements.map((p) => p.trim().toLowerCase()).filter(Boolean)
    : [...BUILTIN_PLACEMENTS]
  const visitorSecret = config.visitorSecret || nanoid(32)

  const peerIp = (c: Context) =>
    clientIpForRateLimit(c, { trustProxy: config.trustProxy })

  /** Visitor identity: rotates daily and never stores the raw IP. */
  async function visitorKey(ip: string): Promise<string> {
    const day = new Date().toISOString().slice(0, 10)
    const hash = await hmacSha256Hex(visitorSecret, `${day}|${visitorNetwork(ip)}`)
    return hash.slice(0, 32)
  }

  /**
   * Resolve who is calling. Returns null when a signature is present but wrong.
   * A forwarded visitor IP is trusted from first-party proxies only: a
   * third-party publisher holds its own secret and could invent visitors.
   */
  async function identify(
    c: Context,
    appId: string,
    action: string,
  ): Promise<Source | null> {
    const secret = config.publisherSecrets?.[appId]
    const signature = c.req.header(PUBLISHER_SIGNATURE_HEADER)
    if (!secret || !signature) return { ip: peerIp(c), signed: false }
    const forwarded = c.req.header(CLIENT_IP_HEADER)?.trim()
    const ok = await verifyPublisherSignature({
      secret,
      appId,
      placement: action,
      clientIp: forwarded,
      timestamp: c.req.header(PUBLISHER_TIMESTAMP_HEADER),
      signature,
    })
    if (!ok) return null
    const thirdParty = Boolean(await store.getPublisher(appId))
    const visitor = forwarded && !thirdParty ? visitorNetwork(forwarded) : peerIp(c)
    return { ip: visitor, signed: true }
  }

  /** Unsigned serve requests must come from a registered origin, if any apply. */
  function unsignedRefusal(
    c: Context,
    appId: string,
    publisher: Publisher | null,
  ): { status: 401 | 403; error: string } | null {
    if (config.publisherSignatureRequired) {
      return { status: 401, error: 'publisher signature required' }
    }
    const origins = [
      ...(config.publisherOrigins?.[appId] ?? []),
      ...(publisher?.origins ?? []),
    ]
    if (!origins.length) {
      return config.publisherSecrets?.[appId] || publisher
        ? { status: 401, error: 'publisher signature required' }
        : null
    }
    const origin = c.req.header('origin')
    const allowed = origin
      ? origins.includes(origin)
      : c.req.header('sec-fetch-site') === 'same-origin'
    return allowed ? null : { status: 403, error: 'origin not allowed' }
  }

  async function resolveAppId(raw: string | undefined) {
    const appId = (raw?.trim() || config.defaultAppId).toLowerCase()
    const publisher = await store.getPublisher(appId)
    if (publisher) {
      return publisher.status === 'approved' ? { appId, publisher } : null
    }
    const known = config.publisherAppIds.map((a) => a.toLowerCase())
    if (known.length && !known.includes(appId)) return null
    return { appId, publisher: null }
  }

  /** Load an impression's creative if it may still be clicked. */
  async function clickTarget(impressionId: string) {
    const impression = await store.getImpression(impressionId)
    if (!impression) return null
    const creative = await store.getCreative(impression.creativeId)
    const campaign = creative ? await store.getCampaign(creative.campaignId) : null
    const eligible = Boolean(
      creative?.active &&
        (creative.reviewStatus ?? 'approved') === 'approved' &&
        campaign?.status === 'active',
    )
    return { impression, creative, campaign, eligible }
  }

  /** Record and bill a click. Returns the amount billed. */
  async function click(c: Context, impressionId: string, ip: string): Promise<number> {
    if (isAutomated(c)) return 0
    if (!(await rateLimiter(`click:${ip}`, 60, 60_000))) return 0
    const result = await store.settleClick({
      impressionId,
      click: { id: `clk_${nanoid(12)}` },
      visitorKey: await visitorKey(ip),
      minAgeMs: config.minClickMs ?? 1_000,
      dailyCap: config.clicksPerVisitorPerDay ?? 1,
    })
    return result.ok ? result.billedUsdc : 0
  }

  for (const path of ['/v1/serve', '/v1/view', '/v1/click', '/v1/config', '/v1/embed.js', '/v1/r/*']) {
    router.use(path, publicCors)
  }

  for (const path of ['/v1/view', '/v1/click']) {
    router.use(path, bodyLimit({ maxSize: 4 * 1024 }))
  }

  router.get('/v1/config', async (c) => {
    const approved = (await store.listPublishers())
      .filter((p) => p.status === 'approved')
      .map((p) => p.appId)
    return c.json({
      defaultAppId: config.defaultAppId,
      publisherAppIds: [...config.publisherAppIds, ...approved],
      placements: allowedPlacements,
      minCpmUsdc: config.minCpmUsdc,
      minCpcUsdc: config.minCpcUsdc,
      publisherSignatureRequired: Boolean(config.publisherSignatureRequired),
    })
  })

  router.get('/v1/embed.js', (c) => {
    c.header('Content-Type', 'application/javascript; charset=utf-8')
    c.header('Cache-Control', 'public, max-age=300')
    return c.body(adEmbedScript({ defaultAppId: config.defaultAppId }))
  })

  router.get('/v1/serve', async (c) => {
    const app = await resolveAppId(c.req.query('appId'))
    if (!app) return c.json({ error: 'unknown appId', creative: null }, 400)
    const placement = normalizePlacement(
      c.req.query('placement') ?? 'native_feed',
      allowedPlacements,
    )
    const source = await identify(c, app.appId, placement)
    if (!source) {
      return c.json({ error: 'invalid publisher signature', creative: null }, 401)
    }
    if (!source.signed) {
      const refusal = unsignedRefusal(c, app.appId, app.publisher)
      if (refusal) {
        return c.json({ error: refusal.error, creative: null }, refusal.status)
      }
    }
    if (!(await rateLimiter(`serve:${source.ip}`, 120, 60_000))) {
      return c.json({ creative: null, rateLimited: true })
    }

    const eligible = await store.listEligibleCreatives(app.appId, placement)
    const picked = shuffleWeighted(eligible)[0]
    if (!picked) return c.json({ creative: null })
    const { creative, campaign } = picked
    // Nothing is billed here: CPM bills on view, CPC on click.
    const impressionId = `imp_${nanoid(21)}`
    await store.recordImpression({
      id: impressionId,
      appId: app.appId,
      placement,
      campaignId: campaign.id,
      creativeId: creative.id,
      at: new Date().toISOString(),
      billedUsdc: 0,
      visitorKey: await visitorKey(source.ip),
    })
    const payload: ServePayload = {
      creative,
      campaignId: campaign.id,
      house: campaign.house,
      impressionId,
    }
    c.header('Cache-Control', 'no-store')
    return c.json(payload)
  })

  router.post('/v1/view', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { impressionId?: unknown }
    const impressionId = String(body.impressionId ?? '').trim()
    const impression = impressionId ? await store.getImpression(impressionId) : null
    if (!impression) return c.json({ error: 'invalid impression' }, 400)
    const source = await identify(c, impression.appId, 'view')
    if (!source) return c.json({ error: 'invalid publisher signature' }, 401)
    if (!(await rateLimiter(`view:${source.ip}`, 120, 60_000))) {
      return c.json({ error: 'rate limited' }, 429)
    }
    if (!isAutomated(c)) {
      await store.confirmView({
        impressionId,
        visitorKey: await visitorKey(source.ip),
        minAgeMs: config.minViewMs ?? 1_000,
        dailyCap: config.viewsPerVisitorPerDay ?? 5,
      })
    }
    // Never say whether it billed: that would help someone probe the rules.
    return c.json({ ok: true })
  })

  router.post('/v1/click', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      impressionId?: unknown
      creativeId?: unknown
      appId?: unknown
    }
    const impressionId = String(body.impressionId ?? '').trim()
    if (!impressionId) return c.json({ error: 'impressionId required' }, 400)
    const target = await clickTarget(impressionId)
    if (
      !target ||
      (body.creativeId && body.creativeId !== target.impression.creativeId) ||
      (body.appId && String(body.appId).toLowerCase() !== target.impression.appId)
    ) {
      return c.json({ error: 'invalid impression' }, 400)
    }
    if (!target.eligible || !target.creative) {
      return c.json({ error: 'not eligible' }, 400)
    }
    const source = await identify(c, target.impression.appId, 'click')
    if (!source) return c.json({ error: 'invalid publisher signature' }, 401)
    const billedUsdc = await click(c, impressionId, source.ip)
    return c.json({ ok: true, href: target.creative.href, billedUsdc })
  })

  /** Click-through link, so middle-click and popup blockers behave normally. */
  router.get('/v1/r/:impressionId', async (c) => {
    const impressionId = c.req.param('impressionId')
    const target = await clickTarget(impressionId)
    if (!target) return c.json({ error: 'not found' }, 404)
    if (!target.eligible || !target.creative) {
      return c.json({ error: 'this ad is no longer running' }, 410)
    }
    const source = await identify(c, target.impression.appId, 'click')
    // HEAD requests come from link checkers, not people.
    if (source && c.req.raw.method === 'GET') await click(c, impressionId, source.ip)
    c.header('Cache-Control', 'no-store')
    return c.redirect(target.creative.href, 302)
  })

  /** Authenticated advertiser rollup */
  router.get('/v1/advertiser/me', async (c) => {
    if (!deps.getUser) return c.json({ error: 'auth not configured' }, 501)
    const user = await deps.getUser(c)
    if (!user?.address) return c.json({ error: 'auth required' }, 401)
    if (!canReadAdvertiserScope(user)) {
      return c.json({ error: 'insufficient scope' }, 403)
    }
    const wallet = user.address.toLowerCase()
    const advertiser = await store.getAdvertiser(wallet)
    const campaigns = await store.listCampaigns(wallet)
    const stats = await store.stats({ wallet })
    return c.json({
      advertiser: advertiser ?? {
        wallet,
        balanceUsdc: 0,
        createdAt: null,
      },
      campaigns,
      stats,
    })
  })

  router.get('/v1/advertiser/stats', async (c) => {
    if (!deps.getUser) return c.json({ error: 'auth not configured' }, 501)
    const user = await deps.getUser(c)
    if (!user?.address) return c.json({ error: 'auth required' }, 401)
    if (!canReadAdvertiserScope(user)) {
      return c.json({ error: 'insufficient scope' }, 403)
    }
    const wallet = user.address.toLowerCase()
    const fromIso = c.req.query('from') ?? undefined
    const toIso = c.req.query('to') ?? undefined
    const stats = await store.stats({ wallet, fromIso, toIso })
    return c.json(stats)
  })

  return { router, fetch: router.fetch, store, config }
}

/** Weighted random order (without replacement) for serve fallback. */
function shuffleWeighted(
  list: { creative: Creative; campaign: Campaign }[],
): (typeof list)[number][] {
  const pool = [...list]
  const out: typeof list = []
  while (pool.length) {
    const total = pool.reduce(
      (s, x) => s + Math.max(1, x.creative.weight),
      0,
    )
    let r = Math.random() * total
    let idx = pool.length - 1
    for (let i = 0; i < pool.length; i++) {
      r -= Math.max(1, pool[i]!.creative.weight)
      if (r <= 0) {
        idx = i
        break
      }
    }
    out.push(pool.splice(idx, 1)[0]!)
  }
  return out
}

const adsBuckets = new Map<string, number[]>()
let adsBucketCalls = 0
function allowAdsWrite(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now()
  adsBucketCalls++
  if (adsBucketCalls % 100 === 0 || adsBuckets.size > 10_000) {
    for (const [k, ts] of adsBuckets) {
      const recent = ts.filter((t) => now - t < windowMs)
      if (recent.length === 0) adsBuckets.delete(k)
      else if (recent.length !== ts.length) adsBuckets.set(k, recent)
    }
  }
  const times = (adsBuckets.get(key) ?? []).filter((t) => now - t < windowMs)
  if (times.length === 0) {
    adsBuckets.delete(key)
  }
  if (times.length >= limit) {
    if (times.length === 0) adsBuckets.delete(key)
    else adsBuckets.set(key, times)
    return false
  }
  times.push(now)
  adsBuckets.set(key, times)
  return true
}
