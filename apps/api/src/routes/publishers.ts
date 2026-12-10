/**
 * Third-party publishers: apply, get approved, earn, get paid. Payouts are sent
 * by the operator from their own wallet and recorded here by transaction hash;
 * this server holds no keys.
 */
import { Hono, type Context } from 'hono'
import { z } from 'zod'
import type { EarningsRow, Publisher } from 'taffy-ads/core'
import { canWriteAdvertiser, isAdminRequest } from '../auth.js'
import { seedHouseForPublishers } from '../seed-house.js'
import type { Env, RouteDeps } from './context.js'

const RESERVED = new Set(['house', 'admin', 'api'])
const MAX_PER_WALLET = 5

export function payoutHoldDays(): number {
  const value = Number(process.env.ADS_PAYOUT_HOLD_DAYS ?? 14)
  if (!Number.isInteger(value) || value < 1 || value > 90) {
    throw new Error('ADS_PAYOUT_HOLD_DAYS must be an integer from 1 to 90')
  }
  return value
}

function defaultRevShareBps(): number {
  const value = Number(process.env.ADS_PUBLISHER_REV_SHARE_BPS ?? 7000)
  if (!Number.isInteger(value) || value < 0 || value > 9000) {
    throw new Error('ADS_PUBLISHER_REV_SHARE_BPS must be an integer from 0 to 9000')
  }
  return value
}

/** The newest day whose earnings have cleared the fraud-review hold. */
function lastPayableDay(): string {
  return new Date(Date.now() - payoutHoldDays() * 864e5).toISOString().slice(0, 10)
}

function payable(earnings: EarningsRow[]): number {
  const through = lastPayableDay()
  const micros = earnings
    .filter((row) => row.status === 'open' && row.day <= through)
    .reduce((sum, row) => sum + Math.round(row.shareUsdc * 1e6), 0)
  return micros / 1e6
}

function isOrigin(value: string): boolean {
  try {
    const url = new URL(value)
    const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1'
    const secure =
      url.protocol === 'https:' ||
      (url.protocol === 'http:' && local && process.env.NODE_ENV !== 'production')
    return secure && url.origin === value
  } catch {
    return false
  }
}

const origins = z.array(z.string().max(200).refine(isOrigin)).min(1).max(10)
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)

const applySchema = z.object({
  appId: z.string().regex(/^[a-z0-9][a-z0-9-]{2,31}$/),
  name: z.string().trim().min(1).max(80),
  origins,
})
const patchSchema = z.object({
  status: z.enum(['pending', 'approved', 'suspended']).optional(),
  revShareBps: z.number().int().min(0).max(9000).optional(),
  origins: origins.optional(),
})

export function publisherRoutes({ store, config, rateLimiter }: RouteDeps): Hono<Env> {
  const r = new Hono<Env>()

  const withEarnings = async (publisher: Publisher) => {
    const earnings = await store.listEarnings(publisher.appId)
    return {
      ...publisher,
      earnings,
      payouts: await store.listPayouts(publisher.appId),
      payableUsdc: payable(earnings),
      payableThroughDay: lastPayableDay(),
    }
  }
  const forbidden = (c: Context) => c.json({ error: 'admin only' }, 403)

  r.post('/v1/publisher/apply', async (c) => {
    const user = c.get('user')
    if (!user) return c.json({ error: 'auth required' }, 401)
    if (!canWriteAdvertiser(user)) return c.json({ error: 'insufficient scope' }, 403)
    if (!(await rateLimiter(`publisher-apply:${user.address}`, 10, 3_600_000))) {
      return c.json({ error: 'rate limited' }, 429)
    }
    const parsed = applySchema.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) {
      return c.json(
        { error: 'invalid application', details: parsed.error.flatten() },
        400,
      )
    }
    const { appId, name } = parsed.data
    const existing = await store.getPublisher(appId)
    const taken =
      RESERVED.has(appId) ||
      config.publisherAppIds.some((id) => id.toLowerCase() === appId) ||
      (existing && (existing.wallet !== user.address || existing.status !== 'pending'))
    if (taken) return c.json({ error: 'appId is taken' }, 409)
    const mine = (await store.listPublishers()).filter((p) => p.wallet === user.address)
    if (!existing && mine.length >= MAX_PER_WALLET) {
      return c.json({ error: 'too many publisher apps for this wallet' }, 409)
    }
    const publisher = await store.savePublisher({
      appId,
      name,
      wallet: user.address,
      status: 'pending',
      revShareBps: existing?.revShareBps ?? defaultRevShareBps(),
      origins: parsed.data.origins,
      createdAt: existing?.createdAt ?? new Date().toISOString(),
    })
    return c.json({ publisher }, 201)
  })

  r.get('/v1/publisher/me', async (c) => {
    const user = c.get('user')
    if (!user) return c.json({ error: 'auth required' }, 401)
    const mine = (await store.listPublishers()).filter((p) => p.wallet === user.address)
    return c.json({ publishers: await Promise.all(mine.map(withEarnings)) })
  })

  r.get('/v1/admin/publishers', async (c) => {
    if (!(await isAdminRequest(c))) return forbidden(c)
    const all = await store.listPublishers()
    return c.json({ publishers: await Promise.all(all.map(withEarnings)) })
  })

  r.patch('/v1/admin/publishers/:appId', async (c) => {
    if (!(await isAdminRequest(c))) return forbidden(c)
    const parsed = patchSchema.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) return c.json({ error: 'invalid publisher update' }, 400)
    const publisher = await store.getPublisher(c.req.param('appId'))
    if (!publisher) return c.json({ error: 'not found' }, 404)
    // An applicant can edit a pending request, so approval says which sites it saw.
    if (parsed.data.status === 'approved' && publisher.status === 'pending' && !parsed.data.origins) {
      return c.json({ error: 'send the origins you reviewed with the approval' }, 400)
    }
    const next = await store.savePublisher({ ...publisher, ...parsed.data })
    if (next.status === 'approved') await seedHouseForPublishers(store, [next.appId])
    return c.json({ publisher: next })
  })

  r.post('/v1/admin/publishers/:appId/reversals', async (c) => {
    if (!(await isAdminRequest(c))) return forbidden(c)
    const parsed = z
      .object({ fromDay: day, throughDay: day })
      .safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) return c.json({ error: 'fromDay and throughDay required' }, 400)
    try {
      return c.json(
        await store.reverseEarnings({ appId: c.req.param('appId'), ...parsed.data }),
      )
    } catch (e) {
      return c.json({ error: e instanceof Error ? e.message : 'reversal failed' }, 400)
    }
  })

  r.post('/v1/admin/publishers/:appId/payouts', async (c) => {
    if (!(await isAdminRequest(c))) return forbidden(c)
    const parsed = z
      .object({ throughDay: day, ref: z.string().regex(/^0x[a-fA-F0-9]{64}$/) })
      .safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) {
      return c.json({ error: 'throughDay and a transaction hash are required' }, 400)
    }
    const { throughDay, ref } = parsed.data
    if (throughDay > lastPayableDay()) {
      return c.json(
        { error: `earnings are held ${payoutHoldDays()} days; pay through ${lastPayableDay()} at most` },
        400,
      )
    }
    const result = await store.recordPayout({
      appId: c.req.param('appId'),
      throughDay,
      ref: ref.toLowerCase(),
    })
    if (!result.ok) {
      return c.json(
        { error: result.reason },
        result.reason === 'unknown_publisher' ? 404 : 409,
      )
    }
    return c.json({ payout: result.payout }, 201)
  })

  return r
}
