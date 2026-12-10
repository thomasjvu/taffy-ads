/** Public early-access form. */
import { Hono } from 'hono'
import { clientIpForRateLimit } from 'taffy-ads/hono'
import { addWaitlistEntry, type WaitlistRole } from '../waitlist.js'
import type { Env, RouteDeps } from './context.js'

export function waitlistRoutes({ rateLimiter }: RouteDeps): Hono<Env> {
  const r = new Hono<Env>()

  r.post('/v1/waitlist', async (c) => {
    const ip = clientIpForRateLimit(c)
    if (!(await rateLimiter(`waitlist:${ip}`, 10, 60 * 60 * 1000))) {
      return c.json({ error: 'Too many requests. Try later.' }, 429)
    }
    const body = (await c.req.json().catch(() => null)) as {
      role?: string
      email?: string
      name?: string
      project?: string
      note?: string
      wallet?: string
    } | null
    if (!body) return c.json({ error: 'invalid body' }, 400)
    try {
      const role = body.role as WaitlistRole
      const { entry, created } = addWaitlistEntry({
        role,
        email: String(body.email ?? ''),
        name: body.name,
        project: body.project,
        note: body.note,
        wallet: body.wallet,
      })
      return c.json(
        {
          ok: true,
          created,
          id: entry.id,
          message: created
            ? 'You are on the list.'
            : 'You are already on the list.',
        },
        created ? 201 : 200,
      )
    } catch (e) {
      return c.json(
        { error: e instanceof Error ? e.message : 'waitlist failed' },
        400,
      )
    }
  })

  return r
}
