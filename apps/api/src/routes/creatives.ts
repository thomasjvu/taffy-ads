/** Advertiser creatives and the hosted copies of approved images. */
import { Hono } from 'hono'
import { nanoid } from 'nanoid'
import { z } from 'zod'
import type { Creative } from 'taffy-ads/core'
import { normalizePlacement } from 'taffy-ads/core'
import { checkCreativePolicy } from '../content-policy.js'
import { creativeRevision, readImage } from '../creative-review.js'
import {
  requireAdvertiserRead,
  requireAdvertiserWrite,
  type Env,
  type RouteDeps,
} from './context.js'

export function creativeRoutes({ store, mediaDir }: RouteDeps): Hono<Env> {
  const r = new Hono<Env>()

  const creativeSchema = z.object({
    campaignId: z.string().min(1),
    placement: z.enum(['sidebar', 'native_feed', 'llm_thinking']),
    title: z.string().min(1).max(120),
    body: z.string().max(500).optional(),
    href: z.string().min(1).max(2000),
    imageUrl: z.string().max(2000).optional(),
    thinkingText: z.string().max(200).optional(),
    weight: z.number().int().min(1).max(100).optional(),
    active: z.boolean().optional(),
  })

  r.post('/v1/advertiser/creatives', async (c) => {
    const user = requireAdvertiserWrite(c)
    if (user instanceof Response) return user
    const parsed = creativeSchema.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) {
      return c.json({ error: 'invalid creative', details: parsed.error.flatten() }, 400)
    }
    const d = parsed.data
    if (!isSafeHref(d.href)) {
      return c.json({ error: 'invalid href' }, 400)
    }
    if (d.imageUrl != null && d.imageUrl.trim() && !isSafeImageUrl(d.imageUrl)) {
      return c.json({ error: 'invalid imageUrl' }, 400)
    }
    const policy = checkCreativePolicy(d)
    if (!policy.ok) {
      return c.json(
        { error: policy.message, code: policy.code, retryable: false },
        400,
      )
    }
    const camp = await store.getCampaign(d.campaignId)
    if (!camp || camp.house) return c.json({ error: 'campaign not found' }, 404)
    if (camp.advertiserWallet !== user.address) {
      return c.json({ error: 'not your campaign' }, 403)
    }
    const placement = normalizePlacement(d.placement)
    if (!camp.placements.includes(placement)) {
      return c.json({ error: 'placement not on campaign' }, 400)
    }
    const creative: Creative = {
      id: `cr_${nanoid(10)}`,
      campaignId: camp.id,
      placement,
      title: d.title.trim(),
      body: d.body?.trim(),
      href: canonicalUrl(d.href)!,
      imageUrl: canonicalUrl(d.imageUrl),
      thinkingText: d.thinkingText?.trim(),
      weight: d.weight ?? 1,
      active: d.active ?? true,
      reviewStatus: 'pending',
    }
    await store.saveCreative(creative)
    return c.json({ creative }, 201)
  })

  r.patch('/v1/advertiser/creatives/:id', async (c) => {
    const user = requireAdvertiserWrite(c)
    if (user instanceof Response) return user
    const id = c.req.param('id')
    // Read the body first, so a slow request cannot undo a review made meanwhile.
    const body = (await c.req.json().catch(() => ({}))) as Partial<Creative>
    const existing = await store.getCreative(id)
    if (!existing) return c.json({ error: 'not found' }, 404)
    const camp = await store.getCampaign(existing.campaignId)
    if (!camp || camp.house || camp.advertiserWallet !== user.address) {
      return c.json({ error: 'not found' }, 404)
    }
    const next: Creative = { ...existing }
    if (typeof body.title === 'string' && body.title.trim()) {
      const t = body.title.trim()
      if (t.length > 120) {
        return c.json({ error: 'title must be ≤ 120 characters' }, 400)
      }
      next.title = t
    }
    if (typeof body.body === 'string') {
      if (body.body.length > 500) {
        return c.json({ error: 'body must be ≤ 500 characters' }, 400)
      }
      next.body = body.body
    }
    if (typeof body.href === 'string' && body.href.trim()) {
      const h = body.href.trim()
      if (h.length > 2000) {
        return c.json({ error: 'href must be ≤ 2000 characters' }, 400)
      }
      if (!isSafeHref(h)) {
        return c.json({ error: 'invalid href' }, 400)
      }
      next.href = canonicalUrl(h)!
    }
    // Sending back the hosted copy unchanged is not an edit.
    if (typeof body.imageUrl === 'string' && body.imageUrl !== existing.imageUrl) {
      if (body.imageUrl.length > 2000) {
        return c.json({ error: 'imageUrl must be ≤ 2000 characters' }, 400)
      }
      if (body.imageUrl.trim() && !isSafeImageUrl(body.imageUrl)) {
        return c.json({ error: 'invalid imageUrl' }, 400)
      }
      next.imageUrl = canonicalUrl(body.imageUrl) ?? ''
    }
    if (typeof body.thinkingText === 'string') {
      if (body.thinkingText.length > 200) {
        return c.json({ error: 'thinkingText must be ≤ 200 characters' }, 400)
      }
      next.thinkingText = body.thinkingText
    }
    // Clamp weight 1..100 to match create schema
    if (typeof body.weight === 'number' && Number.isFinite(body.weight)) {
      const w = Math.round(body.weight)
      if (w < 1 || w > 100) {
        return c.json({ error: 'weight must be an integer 1..100' }, 400)
      }
      next.weight = w
    }
    if (typeof body.active === 'boolean') next.active = body.active
    if (
      body.placement === 'sidebar' ||
      body.placement === 'native_feed' ||
      body.placement === 'llm_thinking'
    ) {
      next.placement = body.placement
    }
    const policy = checkCreativePolicy(next)
    if (!policy.ok) {
      return c.json(
        { error: policy.message, code: policy.code, retryable: false },
        400,
      )
    }
    if (creativeRevision(next) !== creativeRevision(existing)) {
      next.reviewStatus = 'pending'
    }
    await store.saveCreative(next)
    return c.json({ creative: next })
  })

  r.get('/v1/advertiser/creatives', async (c) => {
    const user = requireAdvertiserRead(c)
    if (user instanceof Response) return user
    const creatives = await store.listCreativesForWallet(user.address)
    return c.json({ creatives })
  })

  r.get('/v1/media/:file', (c) => {
    const image = readImage(c.req.param('file'), mediaDir)
    if (!image) return c.json({ error: 'not found' }, 404)
    return c.body(new Uint8Array(image.bytes), 200, {
      'Content-Type': image.type,
      'Cache-Control': 'public, max-age=31536000, immutable',
      'Cross-Origin-Resource-Policy': 'cross-origin',
    })
  })

  return r
}

/** One spelling per URL, so later checks cannot be dodged by case or spaces. */
function canonicalUrl(value: string | undefined): string | undefined {
  const text = value?.trim()
  return text ? new URL(text).href : undefined
}

/** Paid ads link to https pages. */
function isSafeHref(href: string): boolean {
  try {
    const url = new URL(href.trim())
    return url.protocol === 'https:' && !url.username && !url.password
  } catch {
    return false
  }
}

/** Image URLs: https only, max 2000. Empty is ok when optional. */
function isSafeImageUrl(url: string): boolean {
  const u = url.trim()
  if (!u) return true
  return u.length <= 2000 && isSafeHref(u)
}
