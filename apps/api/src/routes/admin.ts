/** Operator routes: overview, review queue, balances, house inventory. */
import { Hono } from 'hono'
import type { CampaignStatus, Creative } from 'taffy-ads/core'
import { creativeRevision, hostImage } from '../creative-review.js'
import { seedHouseForPublishers } from '../seed-house.js'
import { settlementPublicConfig } from '../settlement.js'
import { listWaitlist, waitlistCounts, type WaitlistRole } from '../waitlist.js'
import { requireAdmin, type Env, type RouteDeps } from './context.js'

export function adminRoutes({ store, config, mediaDir, fetchImage }: RouteDeps): Hono<Env> {
  const r = new Hono<Env>()

  r.get('/v1/admin/overview', async (c) => {
    const gate = await requireAdmin(c)
    if (gate instanceof Response) return gate
    const counts = await store.counts()
    // TODO: paginate advertisers when Admin UI needs full list (unbounded load is unsafe)
    const limitRaw = Number(c.req.query('limitAdvertisers') ?? 200)
    const limitAdvertisers = Number.isFinite(limitRaw)
      ? Math.min(500, Math.max(1, Math.floor(limitRaw)))
      : 200
    const advertisers = await store.listAdvertisers(limitAdvertisers)
    const campaigns = await store.listCampaigns(undefined, 200)
    const now = new Date()
    const fromQ = c.req.query('from')
    const toQ = c.req.query('to')
    const fromIso =
      fromQ && fromQ.length > 0
        ? fromQ
        : new Date(now.getTime() - 30 * 864e5).toISOString()
    const toIso = toQ && toQ.length > 0 ? toQ : now.toISOString()
    const stats = await store.stats({ fromIso, toIso })
    const pay = settlementPublicConfig()
    const wl = waitlistCounts()
    return c.json({
      publishers: config.publisherAppIds,
      minCpmUsdc: config.minCpmUsdc,
      minCpcUsdc: config.minCpcUsdc,
      treasury: pay.treasury,
      chainId: pay.chainId,
      settlementAdapter: pay.adapter,
      counts: {
        advertisers: counts.advertisers,
        campaigns: counts.campaigns,
        creatives: counts.creatives,
        activeCampaigns: counts.activeCampaigns,
        houseCampaigns: counts.houseCampaigns,
        waitlist: wl.total,
        waitlistPublishers: wl.publishers,
        waitlistPurchasers: wl.purchasers,
      },
      advertisers,
      campaigns,
      stats,
    })
  })

  r.get('/v1/admin/waitlist', async (c) => {
    const gate = await requireAdmin(c)
    if (gate instanceof Response) return gate
    const role = c.req.query('role') as WaitlistRole | undefined
    const entries =
      role === 'publisher' || role === 'purchaser'
        ? listWaitlist(role)
        : listWaitlist()
    return c.json({ entries, counts: waitlistCounts() })
  })

  r.patch('/v1/admin/campaigns/:id', async (c) => {
    const gate = await requireAdmin(c)
    if (gate instanceof Response) return gate
    const id = c.req.param('id')
    const body = (await c.req.json().catch(() => ({}))) as {
      status?: CampaignStatus
    }
    const existing = await store.getCampaign(id)
    if (!existing) return c.json({ error: 'not found' }, 404)
    const next = { ...existing }
    if (
      body.status === 'draft' ||
      body.status === 'active' ||
      body.status === 'paused' ||
      body.status === 'ended'
    ) {
      next.status = body.status
    }
    await store.saveCampaign(next)
    return c.json({ campaign: next })
  })

  r.get('/v1/admin/creatives', async (c) => {
    const gate = await requireAdmin(c)
    if (gate instanceof Response) return gate
    const creatives = (await store.listCreatives())
      .filter((cr) => cr.reviewStatus === 'pending')
      .map((cr) => ({ ...cr, revision: creativeRevision(cr) }))
    return c.json({ creatives })
  })

  r.post('/v1/admin/creatives/:id/review', async (c) => {
    const gate = await requireAdmin(c)
    if (gate instanceof Response) return gate
    const id = c.req.param('id')
    const body = (await c.req.json().catch(() => ({}))) as {
      decision?: string
      revision?: string
    }
    const decision = body.decision
    if (decision !== 'approved' && decision !== 'rejected') {
      return c.json({ error: 'decision must be approved or rejected' }, 400)
    }
    const creative = await store.getCreative(id)
    if (!creative) return c.json({ error: 'not found' }, 404)
    const changed = () =>
      c.json({ error: 'creative changed since you loaded it' }, 409)
    if (creativeRevision(creative) !== body.revision) return changed()

    let imageUrl = creative.imageUrl
    if (decision === 'approved' && imageUrl && !imageUrl.startsWith('/v1/media/')) {
      try {
        imageUrl = await hostImage(imageUrl, mediaDir, fetchImage)
      } catch (e) {
        const reason = e instanceof Error ? e.message : 'download failed'
        return c.json({ error: `could not copy the image: ${reason}` }, 400)
      }
    }
    // The advertiser may have edited while the image was downloading.
    const latest = await store.getCreative(id)
    if (!latest || creativeRevision(latest) !== body.revision) return changed()
    const next: Creative = { ...latest, imageUrl, reviewStatus: decision }
    await store.saveCreative(next)
    return c.json({ creative: next })
  })

  r.post('/v1/admin/house/seed', async (c) => {
    const gate = await requireAdmin(c)
    if (gate instanceof Response) return gate
    const approved = (await store.listPublishers())
      .filter((p) => p.status === 'approved')
      .map((p) => p.appId)
    const publishers = [...config.publisherAppIds, ...approved]
    await seedHouseForPublishers(store, publishers)
    return c.json({ ok: true, publishers })
  })

  r.post('/v1/admin/advertisers/:wallet/adjust', async (c) => {
    const gate = await requireAdmin(c)
    if (gate instanceof Response) return gate
    const wallet = c.req.param('wallet').toLowerCase()
    const body = (await c.req.json().catch(() => ({}))) as { deltaUsdc?: number }
    const delta = Number(body.deltaUsdc)
    if (!Number.isFinite(delta) || delta === 0) {
      return c.json({ error: 'deltaUsdc required nonzero' }, 400)
    }
    await store.upsertAdvertiser(wallet)
    try {
      const adv =
        delta > 0
          ? await store.creditAdvertiser(wallet, delta)
          : await store.debitAdvertiser(wallet, Math.abs(delta))
      return c.json({ advertiser: adv })
    } catch (e) {
      return c.json(
        { error: e instanceof Error ? e.message : 'adjust failed' },
        400,
      )
    }
  })

  return r
}
