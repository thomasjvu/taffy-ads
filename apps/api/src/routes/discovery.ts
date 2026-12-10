/** Public capability document for agents. */
import { Hono } from 'hono'
import { version } from '../version.js'
import { minTopUpUsd, settlementPublicConfig } from '../settlement.js'
import { siteConfig } from '../site.js'
import { x402Enabled, x402Summary } from '../x402.js'
import type { Env, RouteDeps } from './context.js'

export function discoveryRoutes({ config }: RouteDeps): Hono<Env> {
  const r = new Hono<Env>()

  r.get('/v1/agent', (c) => {
    const minTop = minTopUpUsd()
    const site = siteConfig()
    let settlement: ReturnType<typeof settlementPublicConfig> | { adapter: string; error: string }
    try {
      settlement = settlementPublicConfig()
    } catch (e) {
      settlement = {
        adapter: 'error',
        error: e instanceof Error ? e.message : String(e),
      }
    }
    return c.json({
      name: site.name,
      version,
      description: `${site.tagline} Strict acceptable use: no CSAM, hate or abuse.`,
      documentation: {
        agent: '/docs/AGENT.md',
        x402: '/docs/X402.md',
        howItWorks: '/docs/HOW_IT_WORKS.md',
        pricing: '/docs/PRICING.md',
        terms: '/docs/TERMS.md',
        privacy: '/docs/PRIVACY.md',
        acceptableUse: '/docs/ACCEPTABLE_USE.md',
        legal: '/docs/LEGAL.md',
        llms: '/llms.txt',
        openapi: '/api/openapi.json',
      },
      policy: {
        prohibited: ['csam', 'hate', 'harassment', 'scams', 'malware', 'fraud'],
        acceptableUse: '/acceptable-use',
      },
      placements: ['sidebar', 'native_feed', 'llm_thinking'],
      publishers: config.publisherAppIds,
      floors: {
        minCpmUsd: config.minCpmUsdc,
        minCpcUsd: config.minCpcUsdc,
        minTopUpUsd: minTop,
      },
      auth: {
        browser: 'personal_sign challenge → session cookie',
        agent: ['x402-payment', 'api-key', 'signed-session'],
        challenge: 'POST /v1/auth/challenge',
        session: 'POST /v1/auth/session',
      },
      settlement,
      payments: {
        createOrder: 'POST /api/ads/v1/payments/orders',
        confirmOrder: 'POST /api/ads/v1/payments/orders/:id/confirm',
        x402: {
          enabled: x402Enabled(),
          topUp: 'POST /api/ads/v1/x402/top-up',
          ...(x402Enabled() ? x402Summary() : {}),
        },
      },
      resources: {
        serve: 'GET /api/ads/v1/serve?appId=&placement=',
        view: 'POST /api/ads/v1/view',
        click: 'GET /api/ads/v1/r/:impressionId',
        config: 'GET /api/ads/v1/config',
        advertiserMe: 'GET /api/ads/v1/advertiser/me',
      },
    })
  })

  return r
}
