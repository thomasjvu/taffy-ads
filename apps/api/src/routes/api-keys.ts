/** Advertiser API keys for agents. */
import { Hono } from 'hono'
import {
  createApiKey,
  isValidApiKeyScope,
  listApiKeys,
  revokeApiKey,
} from '../api-keys.js'
import {
  requireAdvertiserRead,
  requireAdvertiserWrite,
  type Env,
  type RouteDeps,
} from './context.js'

export function apiKeyRoutes(_deps: RouteDeps): Hono<Env> {
  const r = new Hono<Env>()

  r.get('/v1/advertiser/api-keys', async (c) => {
    const user = requireAdvertiserRead(c)
    if (user instanceof Response) return user
    return c.json({ keys: await listApiKeys(user.address) })
  })

  r.post('/v1/advertiser/api-keys', async (c) => {
    const user = requireAdvertiserWrite(c)
    if (user instanceof Response) return user
    const body = (await c.req.json().catch(() => ({}))) as {
      scope?: string
    }
    if (body.scope != null && !isValidApiKeyScope(body.scope)) {
      return c.json({ error: 'invalid scope' }, 400)
    }
    const { record, secret } = await createApiKey({
      wallet: user.address,
      scope: body.scope ?? 'advertiser',
    })
    const { hash: _h, ...safe } = record
    return c.json(
      {
        key: safe,
        secret,
        message: 'Store secret now — it will not be shown again.',
      },
      201,
    )
  })

  r.post('/v1/advertiser/api-keys/:id/revoke', async (c) => {
    const user = requireAdvertiserWrite(c)
    if (user instanceof Response) return user
    const ok = await revokeApiKey(c.req.param('id'), user.address)
    if (!ok) return c.json({ error: 'not found' }, 404)
    return c.json({ ok: true })
  })

  return r
}
