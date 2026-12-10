/**
 * Server-side SDK helpers for embedding Taffy or proxying signed publisher
 * requests from Next.js, Remix, SvelteKit, Astro, Bun, Deno, Hono, or Node.
 */
import { normalizePlacement, type AdPlacement } from '../core/types.js'
import {
  PUBLISHER_SIGNATURE_HEADER,
  PUBLISHER_TIMESTAMP_HEADER,
  signPublisherRequest,
  verifyPublisherSignature,
} from '../crypto/index.js'
import {
  clientIpForRateLimit,
  createAdsService,
  isPublicAdPath,
  type AdsRouterDeps,
  type AdsService,
  type AdsUser,
  type ClientIpOptions,
  type ClientIpSource,
} from '../hono/router.js'
import { createAdsStore, resolveStoreAdapter } from '../store/create.js'
import { createMemoryAdsStore } from '../store/memory.js'
import type { AdsStore } from '../store/types.js'

export {
  PUBLISHER_SIGNATURE_HEADER,
  PUBLISHER_TIMESTAMP_HEADER,
  signPublisherRequest,
  verifyPublisherSignature,
  clientIpForRateLimit,
  createAdsService,
  createAdsStore,
  createMemoryAdsStore,
  resolveStoreAdapter,
}
export type {
  AdsRouterDeps,
  AdsService,
  AdsStore,
  AdsUser,
  ClientIpOptions,
  ClientIpSource,
}

export type TaffyHandlerOptions = AdsRouterDeps & {
  /**
   * Optional mount prefix to strip from incoming request paths before routing,
   * e.g. `'/api/ads'` when mounted in Next.js App Router (`/api/ads/[...path]`).
   */
  basePath?: string
  /** Optional allowed CORS origins for standalone embedding. */
  corsOrigins?: string[]
}

function stripBasePath(request: Request, basePath?: string): Request {
  if (!basePath) return request
  const prefix = basePath.replace(/\/+$/, '')
  if (!prefix) return request
  const url = new URL(request.url)
  if (!url.pathname.startsWith(prefix)) return request
  const rest = url.pathname.slice(prefix.length) || '/'
  url.pathname = rest.startsWith('/') ? rest : `/${rest}`
  return new Request(url.toString(), request)
}

function applyCors(
  response: Response,
  origin: string | null,
  corsOrigins?: string[],
): Response {
  // The publisher API sets its own credential-free CORS headers.
  if (!corsOrigins?.length) return response
  const allow =
    origin && (corsOrigins.includes('*') || corsOrigins.includes(origin))
      ? origin
      : corsOrigins[0] ?? ''
  if (!allow) return response
  const headers = new Headers(response.headers)
  headers.set('Access-Control-Allow-Origin', allow)
  headers.set('Access-Control-Allow-Methods', 'GET, POST, PATCH, OPTIONS')
  headers.set(
    'Access-Control-Allow-Headers',
    'Content-Type, Authorization, x-api-key, x-wallet-address, x-ads-publisher-timestamp, x-ads-publisher-signature',
  )
  headers.set('Vary', 'Origin')
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  })
}

/**
 * Create a Web-Standard `(request: Request) => Promise<Response>` handler
 * wrapping Taffy's core ads router. Works directly in Next.js App Router,
 * Bun, Deno, Cloudflare Workers, SvelteKit, and Node fetch servers.
 */
export function createTaffyHandler(
  opts: TaffyHandlerOptions,
): (request: Request) => Promise<Response> {
  const service = createAdsService(opts)
  return async (request: Request): Promise<Response> => {
    const origin = request.headers.get('origin')
    const publicPath = isPublicAdPath(new URL(request.url).pathname)
    if (!publicPath && request.method === 'OPTIONS' && opts.corsOrigins?.length) {
      return applyCors(new Response(null, { status: 204 }), origin, opts.corsOrigins)
    }
    const normalized = stripBasePath(request, opts.basePath)
    const res = await service.fetch(normalized)
    return publicPath ? res : applyCors(res, origin, opts.corsOrigins)
  }
}

export type TaffyProxyHandlerOptions = {
  /** Upstream Taffy API base URL, e.g. `https://ads.example.com/api/ads`. */
  upstreamBaseUrl: string
  /** Your registered publisher appId. */
  appId: string
  /** Server-only publisher HMAC secret (kept strictly on your backend). */
  publisherSecret: string
  /**
   * The visitor's IP, from a source your host controls (socket address, or a
   * header your proxy overwrites such as `cf-connecting-ip`). Without it all
   * your visitors share one rate limit and one set of frequency caps.
   */
  getClientIp: (request: Request) => string | undefined
  /** Optional mount prefix to strip before routing, e.g. `'/api/taffy'`. */
  basePath?: string
  /** Optional placement allowlist enforced by the proxy. */
  allowedPlacements?: readonly AdPlacement[]
  /** Custom fetch implementation. */
  fetchImpl?: typeof fetch
}

/** Request headers the ad server uses to recognise bots and prefetches. */
const FORWARDED_HEADERS = ['user-agent', 'sec-purpose', 'purpose']

/**
 * Drop-in server-side proxy for the publisher API (serve, view, click,
 * click redirect, config and hosted images).
 *
 * Keeps `publisherSecret` on the server while browser components use
 * `baseUrl="/api/taffy"`. The ad server trusts the forwarded visitor IP only
 * for first-party apps; third-party publishers embed from the browser instead.
 */
export function createTaffyProxyHandler(
  opts: TaffyProxyHandlerOptions,
): (request: Request) => Promise<Response> {
  const upstream = opts.upstreamBaseUrl
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/v1$/, '')
  const appId = opts.appId.trim().toLowerCase()
  const fetchFn = opts.fetchImpl ?? globalThis.fetch

  async function forward(
    request: Request,
    path: string,
    action: string,
    body?: string,
  ): Promise<Response> {
    const signed = await signPublisherRequest({
      secret: opts.publisherSecret,
      appId,
      placement: action,
      clientIp: opts.getClientIp(request),
    })
    const headers: Record<string, string> = { ...signed.headers }
    for (const name of FORWARDED_HEADERS) {
      const value = request.headers.get(name)
      if (value) headers[name] = value
    }
    if (body !== undefined) headers['content-type'] = 'application/json'
    const up = await fetchFn(`${upstream}${path}`, {
      method: request.method,
      headers,
      body,
      redirect: 'manual',
    })
    const reply: Record<string, string> = { 'cache-control': 'no-store' }
    for (const name of ['content-type', 'location']) {
      const value = up.headers.get(name)
      if (value) reply[name] = value
    }
    return new Response(up.body, { status: up.status, headers: reply })
  }

  return async (request: Request): Promise<Response> => {
    const url = new URL(stripBasePath(request, opts.basePath).url)
    const pathname = url.pathname.replace(/\/+$/, '')
    const isRead = request.method === 'GET' || request.method === 'HEAD'

    if (request.method === 'GET' && pathname === '/v1/serve') {
      const placement = normalizePlacement(
        url.searchParams.get('placement') ?? 'native_feed',
        opts.allowedPlacements,
      )
      const q = new URLSearchParams({ appId, placement })
      return forward(request, `/v1/serve?${q}`, placement)
    }
    if (request.method === 'POST' && (pathname === '/v1/view' || pathname === '/v1/click')) {
      return forward(request, pathname, pathname.slice('/v1/'.length), await request.text())
    }
    if (isRead && /^\/v1\/r\/[\w-]+$/.test(pathname)) {
      return forward(request, pathname, 'click')
    }
    if (isRead && (pathname === '/v1/config' || /^\/v1\/media\/[\w.-]+$/.test(pathname))) {
      const up = await fetchFn(`${upstream}${pathname}`)
      return new Response(up.body, {
        status: up.status,
        headers: { 'content-type': up.headers.get('content-type') ?? 'application/json' },
      })
    }

    return new Response(JSON.stringify({ error: 'not found' }), {
      status: 404,
      headers: { 'content-type': 'application/json' },
    })
  }
}
