/**
 * Unified, runtime-agnostic TypeScript client for the Taffy ad network API.
 * Operator calls live in `taffy-ads/client/admin`.
 * Uses only Web-Standard APIs (`fetch`, `TextEncoder`, `btoa`, `crypto.subtle`),
 * so it runs identically in browsers, Node 22+, Bun, Deno, and Edge runtimes.
 */
import type {
  AdPlacement,
  AdvertiserMeResponse,
  ApiKeyRecord,
  ApiKeyScope,
  AuthChallengeResponse,
  AuthMeResponse,
  AuthSessionResponse,
  Campaign,
  ClickRequest,
  ClickResponse,
  CreateCampaignInput,
  Publisher,
  EarningsRow,
  Payout,
  CreateCreativeInput,
  Creative,
  NetworkConfigResponse,
  PaymentConfirmResponse,
  PaymentOrder,
  PaymentConfigResponse,
  ServeResponse,
  StatsResponse,
  UpdateCampaignInput,
  UpdateCreativeInput,
  WaitlistEntryInput,
  WaitlistResponse,
  X402TopUpResponse,
} from '../core/types.js'
import { postEvent } from '../browser/track.js'
import { signPublisherRequest } from '../crypto/index.js'

export type CapabilityDoc = {
  name: string
  version: string
  placements: string[]
  floors: Record<string, number>
  payments: unknown
  documentation: Record<string, string>
  [key: string]: unknown
}

export class TaffyApiError extends Error {
  readonly status: number
  readonly code?: string
  readonly retryable?: boolean
  readonly details?: unknown
  readonly body: unknown

  constructor(
    message: string,
    args: {
      status: number
      code?: string
      retryable?: boolean
      details?: unknown
      body?: unknown
    },
  ) {
    super(message)
    this.name = 'TaffyApiError'
    this.status = args.status
    this.code = args.code
    this.retryable = args.retryable
    this.details = args.details
    this.body = args.body
  }
}

export type TaffyClientOptions = {
  /** Base URL for the ads API, e.g. `https://ads.example.com/api/ads` or `/api/ads`. */
  baseUrl: string
  /** Default publisher appId for `ads.serve` / `ads.click`. */
  appId?: string
  /** Advertiser or publisher API key (`sk_ads_...`). */
  apiKey?: string
  /** Optional wallet address header (non-prod / x402 convenience). */
  wallet?: string
  /** Optional admin secret (`x-admin-secret`). */
  adminSecret?: string
  /**
   * Optional server-only publisher HMAC secret. When set, `ads.serve()`
   * automatically signs requests with `x-ads-publisher-timestamp` and
   * `x-ads-publisher-signature`. Never pass this in browser bundles.
   */
  publisherSecret?: string
  /** Static extra headers or dynamic header resolver per request. */
  headers?:
    | Record<string, string>
    | (() => Record<string, string> | Promise<Record<string, string>>)
  /** Fetch credentials mode. Defaults to `'omit'` for absolute URLs and `'include'` for relative URLs. */
  credentials?: RequestCredentials
  /** Custom `fetch` implementation (for testing or custom transports). */
  fetchImpl?: typeof fetch
}

function normalizeBaseUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, '').replace(/\/v1$/, '')
}

function joinUrl(base: string, path: string): string {
  const cleanPath = path.startsWith('/') ? path : `/${path}`
  return `${base}${cleanPath}`
}

function defaultCredentials(baseUrl: string): RequestCredentials {
  return /^https?:\/\//i.test(baseUrl) ? 'omit' : 'include'
}

/** Runtime-safe UTF-8 → base64 encoder (no Node `Buffer` dependency). */
export function encodeBase64Utf8(text: string): string {
  const bytes = new TextEncoder().encode(text)
  let binary = ''
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]!)
  }
  return btoa(binary)
}

export function createTaffyClient(opts: TaffyClientOptions) {
  const baseUrl = normalizeBaseUrl(opts.baseUrl)
  const fetchFn = opts.fetchImpl ?? globalThis.fetch
  const credentials = opts.credentials ?? defaultCredentials(baseUrl)

  async function buildHeaders(
    extra?: Record<string, string>,
    hasBody = false,
  ): Promise<Record<string, string>> {
    const resolvedDynamic =
      typeof opts.headers === 'function' ? await opts.headers() : opts.headers
    const h: Record<string, string> = {
      accept: 'application/json',
      ...(hasBody ? { 'content-type': 'application/json' } : {}),
      ...resolvedDynamic,
      ...extra,
    }
    if (opts.wallet && !h['x-wallet-address']) {
      h['x-wallet-address'] = opts.wallet
    }
    if (opts.apiKey && !h['x-api-key'] && !h.authorization && !h.Authorization) {
      h['x-api-key'] = opts.apiKey
    }
    if (opts.adminSecret && !h['x-admin-secret']) {
      h['x-admin-secret'] = opts.adminSecret
    }
    return h
  }

  async function request<T>(
    path: string,
    init?: {
      method?: string
      body?: unknown
      headers?: Record<string, string>
      signal?: AbortSignal
      keepalive?: boolean
      credentials?: RequestCredentials
    },
  ): Promise<T> {
    const hasBody = init?.body !== undefined
    const res = await fetchFn(joinUrl(baseUrl, path), {
      method: init?.method ?? 'GET',
      credentials: init?.credentials ?? credentials,
      headers: await buildHeaders(init?.headers, hasBody),
      body: hasBody ? JSON.stringify(init.body) : undefined,
      signal: init?.signal,
      keepalive: init?.keepalive,
    })

    const data = (await res.json().catch(() => null)) as Record<
      string,
      unknown
    > | null
    if (!res.ok) {
      const msg =
        typeof data?.error === 'string'
          ? data.error
          : `Taffy API error (${res.status})`
      throw new TaffyApiError(msg, {
        status: res.status,
        code: typeof data?.code === 'string' ? data.code : undefined,
        retryable:
          typeof data?.retryable === 'boolean' ? data.retryable : undefined,
        details: data?.details,
        body: data,
      })
    }
    return data as T
  }

  const ads = {
    config(signal?: AbortSignal): Promise<NetworkConfigResponse> {
      return request<NetworkConfigResponse>('/v1/config', { signal })
    },

    async serve(args: {
      appId?: string
      placement: AdPlacement
      headers?: Record<string, string>
      signal?: AbortSignal
      /**
       * Visitor IP when serving on their behalf (SSR). Signed with
       * `publisherSecret`; without it their view cannot bill.
       */
      clientIp?: string
    }): Promise<ServeResponse> {
      const appId = args.appId ?? opts.appId
      if (!appId) {
        throw new Error(
          'appId is required: pass it to ads.serve({ appId }) or createTaffyClient({ appId })',
        )
      }
      const q = new URLSearchParams({
        appId,
        placement: args.placement,
      })
      let signedHeaders: Record<string, string> | undefined
      if (opts.publisherSecret) {
        const signed = await signPublisherRequest({
          secret: opts.publisherSecret,
          appId,
          placement: args.placement,
          clientIp: args.clientIp,
        })
        signedHeaders = signed.headers
      }
      return request<ServeResponse>(`/v1/serve?${q}`, {
        headers: { ...signedHeaders, ...args.headers },
        signal: args.signal,
      })
    },

    click(
      body: ClickRequest & { keepalive?: boolean; signal?: AbortSignal },
    ): Promise<ClickResponse> {
      const { keepalive, signal, ...payload } = body
      return request<ClickResponse>('/v1/click', {
        method: 'POST',
        body: payload,
        keepalive,
        signal,
      })
    },

    /** Report that a served ad was seen. CPM bills here. */
    view(impressionId: string): Promise<{ ok: boolean }> {
      return request<{ ok: boolean }>('/v1/view', {
        method: 'POST',
        body: { impressionId },
      })
    },

    /** Fire-and-forget click that survives the page being closed. */
    clickBeacon(body: ClickRequest): void {
      postEvent(joinUrl(baseUrl, '/v1/click'), body, fetchFn)
    },
  }

  const auth = {
    me(): Promise<AuthMeResponse> {
      return request<AuthMeResponse>('/v1/auth/me')
    },
    challenge(address: string): Promise<AuthChallengeResponse> {
      return request<AuthChallengeResponse>('/v1/auth/challenge', {
        method: 'POST',
        body: { address },
      })
    },
    createSession(body: {
      address: string
      signature: string
      nonce?: string
      message?: string
    }): Promise<AuthSessionResponse> {
      return request<AuthSessionResponse>('/v1/auth/session', {
        method: 'POST',
        body,
      })
    },
    logout(): Promise<{ ok: boolean }> {
      return request<{ ok: boolean }>('/v1/auth/logout', { method: 'POST' })
    },
  }

  const advertiser = {
    me(): Promise<AdvertiserMeResponse> {
      return request<AdvertiserMeResponse>('/v1/advertiser/me')
    },
    stats(args?: { from?: string; to?: string }): Promise<StatsResponse> {
      const q = new URLSearchParams()
      if (args?.from) q.set('from', args.from)
      if (args?.to) q.set('to', args.to)
      const qs = q.toString()
      return request<StatsResponse>(
        `/v1/advertiser/stats${qs ? `?${qs}` : ''}`,
      )
    },
    createCampaign(input: CreateCampaignInput): Promise<{ campaign: Campaign }> {
      return request<{ campaign: Campaign }>('/v1/advertiser/campaigns', {
        method: 'POST',
        body: input,
      })
    },
    updateCampaign(
      id: string,
      patch: UpdateCampaignInput,
    ): Promise<{ campaign: Campaign }> {
      return request<{ campaign: Campaign }>(
        `/v1/advertiser/campaigns/${encodeURIComponent(id)}`,
        { method: 'PATCH', body: patch },
      )
    },
    listCreatives(): Promise<{ creatives: Creative[] }> {
      return request<{ creatives: Creative[] }>('/v1/advertiser/creatives')
    },
    createCreative(input: CreateCreativeInput): Promise<{ creative: Creative }> {
      return request<{ creative: Creative }>('/v1/advertiser/creatives', {
        method: 'POST',
        body: input,
      })
    },
    updateCreative(
      id: string,
      patch: UpdateCreativeInput,
    ): Promise<{ creative: Creative }> {
      return request<{ creative: Creative }>(
        `/v1/advertiser/creatives/${encodeURIComponent(id)}`,
        { method: 'PATCH', body: patch },
      )
    },
    listApiKeys(): Promise<{ keys: ApiKeyRecord[] }> {
      return request<{ keys: ApiKeyRecord[] }>('/v1/advertiser/api-keys')
    },
    createApiKey(scope?: ApiKeyScope): Promise<{
      key: ApiKeyRecord
      secret: string
      message: string
    }> {
      return request<{
        key: ApiKeyRecord
        secret: string
        message: string
      }>('/v1/advertiser/api-keys', {
        method: 'POST',
        body: scope ? { scope } : {},
      })
    },
    revokeApiKey(id: string): Promise<{ ok: boolean }> {
      return request<{ ok: boolean }>(
        `/v1/advertiser/api-keys/${encodeURIComponent(id)}/revoke`,
        { method: 'POST' },
      )
    },
  }

  const payments = {
    config(): Promise<PaymentConfigResponse> {
      return request<PaymentConfigResponse>('/v1/payments/config')
    },
    /** Open a top-up order. Send exactly its `amountAtomic`, then confirm. */
    createOrder(amountUsdc: number): Promise<PaymentOrder> {
      return request<PaymentOrder>('/v1/payments/orders', {
        method: 'POST',
        body: { amountUsdc },
      })
    },
    /** Poll until `status` is `completed`. Safe to repeat. */
    confirmOrder(orderId: string, txHash: string): Promise<PaymentConfirmResponse> {
      return request<PaymentConfirmResponse>(
        `/v1/payments/orders/${encodeURIComponent(orderId)}/confirm`,
        { method: 'POST', body: { txHash } },
      )
    },
  }

  /** Third-party sites that earn from their ad slots. */
  const publishers = {
    apply(input: {
      appId: string
      name: string
      origins: string[]
    }): Promise<{ publisher: Publisher }> {
      return request<{ publisher: Publisher }>('/v1/publisher/apply', {
        method: 'POST',
        body: input,
      })
    },
    me(): Promise<{
      publishers: (Publisher & {
        earnings: EarningsRow[]
        payouts: Payout[]
        payableUsdc: number
        payableThroughDay: string
      })[]
    }> {
      return request('/v1/publisher/me')
    },
  }

  const x402 = {
    /**
     * Request an HTTP 402 payment challenge (omit `paymentPayload`) or settle
     * a top-up (provide `paymentPayload`). Returns `{ status, paymentRequired, data }`
     * without throwing on HTTP 402.
     */
    async topUp(args: {
      amountUsd: number
      wallet?: string
      paymentPayload?: object | string
    }): Promise<X402TopUpResponse> {
      const extra: Record<string, string> = {}
      if (args.paymentPayload) {
        extra['x-402-payment'] =
          typeof args.paymentPayload === 'string'
            ? args.paymentPayload
            : encodeBase64Utf8(JSON.stringify(args.paymentPayload))
      }
      const res = await fetchFn(joinUrl(baseUrl, '/v1/x402/top-up'), {
        method: 'POST',
        credentials,
        headers: await buildHeaders(extra, true),
        body: JSON.stringify({
          amountUsd: args.amountUsd,
          wallet: args.wallet ?? opts.wallet,
        }),
      })
      const data = ((await res.json().catch(() => ({}))) ?? {}) as Record<
        string,
        unknown
      >
      return {
        status: res.status,
        paymentRequired: res.headers.get('PAYMENT-REQUIRED'),
        data,
      }
    },
  }

  const agent = {
    capabilities(signal?: AbortSignal): Promise<CapabilityDoc> {
      return request<CapabilityDoc>('/v1/agent', { signal })
    },
  }

  const waitlist = {
    join(input: WaitlistEntryInput): Promise<WaitlistResponse> {
      return request<WaitlistResponse>('/v1/waitlist', {
        method: 'POST',
        body: input,
      })
    },
  }

  return {
    baseUrl,
    ads,
    auth,
    advertiser,
    payments,
    x402,
    publishers,
    agent,
    waitlist,
    /** Authenticated request for extension clients (admin). */
    request,
  }
}

export type TaffyClient = ReturnType<typeof createTaffyClient>
