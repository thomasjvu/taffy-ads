/** Advertiser campaigns. */
import { Hono } from 'hono'
import { nanoid } from 'nanoid'
import { z } from 'zod'
import type { AdPlacement, BidType, Campaign, CampaignStatus } from 'taffy-ads/core'
import { requireAdvertiserWrite, type Env, type RouteDeps } from './context.js'

export function campaignRoutes({ store, config }: RouteDeps): Hono<Env> {
  const r = new Hono<Env>()

  /** Campaigns may target configured apps and approved publishers, never `*`. */
  async function appIdsError(appIds: string[]): Promise<string | null> {
    const allowed = config.publisherAppIds.map((a) => a.toLowerCase())
    for (const id of appIds) {
      const lower = String(id).toLowerCase()
      if (lower === '*') return 'appId "*" is not allowed'
      if (allowed.length && allowed.includes(lower)) continue
      const publisher = await store.getPublisher(lower)
      if (publisher?.status !== 'approved' && (allowed.length || publisher)) {
        return `unknown appId: ${id}`
      }
    }
    return null
  }

  const campaignSchema = z.object({
    name: z.string().trim().min(1).max(120),
    status: z.enum(['draft', 'active', 'paused', 'ended']).optional(),
    appIds: z.array(z.string().trim().min(1).max(40)).min(1),
    placements: z
      .array(z.enum(['sidebar', 'native_feed', 'llm_thinking']))
      .min(1),
    bidType: z.enum(['cpm', 'cpc']),
    bidUsdc: z.number().finite().positive(),
    dailyBudgetUsdc: z.number().finite().positive().nullable().optional(),
    totalBudgetUsdc: z.number().finite().positive().nullable().optional(),
  })
  const campaignPatchSchema = campaignSchema.partial()
  const campaignValidationError = (error: z.ZodError) => {
    const fields = Object.keys(error.flatten().fieldErrors)
    return fields.length > 0
      ? `invalid campaign: ${fields.join(', ')}`
      : 'invalid campaign'
  }

  r.post('/v1/advertiser/campaigns', async (c) => {
    const user = requireAdvertiserWrite(c)
    if (user instanceof Response) return user
    const parsed = campaignSchema.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) {
      return c.json({ error: campaignValidationError(parsed.error), details: parsed.error.flatten() }, 400)
    }
    const d = parsed.data
    const appIdsErr = await appIdsError(d.appIds)
    if (appIdsErr) {
      return c.json({ error: appIdsErr }, 400)
    }
    const min =
      d.bidType === 'cpm' ? config.minCpmUsdc : config.minCpcUsdc
    if (d.bidUsdc < min) {
      return c.json({ error: `bidUsdc must be ≥ ${min}` }, 400)
    }
    const now = new Date().toISOString()
    const camp: Campaign = {
      id: `camp_${nanoid(10)}`,
      advertiserWallet: user.address,
      name: d.name.trim(),
      status: (d.status ?? 'draft') as CampaignStatus,
      appIds: d.appIds.map((a) => a.toLowerCase()),
      placements: d.placements as AdPlacement[],
      bidType: d.bidType as BidType,
      bidUsdc: d.bidUsdc,
      dailyBudgetUsdc: d.dailyBudgetUsdc ?? null,
      totalBudgetUsdc: d.totalBudgetUsdc ?? null,
      spentUsdc: 0,
      spentTodayUsdc: 0,
      spentDay: now.slice(0, 10),
      house: false,
      createdAt: now,
    }
    await store.saveCampaign(camp)
    return c.json({ campaign: camp }, 201)
  })

  r.patch('/v1/advertiser/campaigns/:id', async (c) => {
    const user = requireAdvertiserWrite(c)
    if (user instanceof Response) return user
    const id = c.req.param('id')
    // Read the body first: no waiting between reading a record and saving it.
    const rawBody = await c.req.json().catch(() => null)
    const existing = await store.getCampaign(id)
    if (!existing || existing.house) return c.json({ error: 'not found' }, 404)
    if (existing.advertiserWallet !== user.address) {
      return c.json({ error: 'not your campaign' }, 403)
    }
    const parsedPatch = campaignPatchSchema.safeParse(rawBody)
    if (!parsedPatch.success) {
      return c.json({ error: campaignValidationError(parsedPatch.error), details: parsedPatch.error.flatten() }, 400)
    }
    const body = parsedPatch.data
    const next: Campaign = { ...existing }
    if (body.name !== undefined) next.name = body.name
    if (body.status !== undefined) next.status = body.status
    if (body.appIds !== undefined) {
      const appIdsErr = await appIdsError(body.appIds)
      if (appIdsErr) {
        return c.json({ error: appIdsErr }, 400)
      }
      next.appIds = body.appIds.map((a) => a.toLowerCase())
    }
    if (body.placements !== undefined) {
      next.placements = body.placements as AdPlacement[]
    }
    if (body.bidType !== undefined) next.bidType = body.bidType
    if (body.bidUsdc !== undefined) next.bidUsdc = body.bidUsdc
    if (body.dailyBudgetUsdc !== undefined) {
      next.dailyBudgetUsdc = body.dailyBudgetUsdc
    }
    if (body.totalBudgetUsdc !== undefined) {
      next.totalBudgetUsdc = body.totalBudgetUsdc
    }
    const final = campaignSchema.safeParse(next)
    if (!final.success) {
      return c.json({ error: campaignValidationError(final.error), details: final.error.flatten() }, 400)
    }
    const finalAppIdsErr = await appIdsError(final.data.appIds)
    if (finalAppIdsErr) return c.json({ error: finalAppIdsErr }, 400)
    const finalMinimum = final.data.bidType === 'cpm' ? config.minCpmUsdc : config.minCpcUsdc
    if (final.data.bidUsdc < finalMinimum) {
      return c.json({ error: `bidUsdc must be ≥ ${finalMinimum}` }, 400)
    }
    await store.saveCampaign(next)
    return c.json({ campaign: next })
  })

  return r
}
