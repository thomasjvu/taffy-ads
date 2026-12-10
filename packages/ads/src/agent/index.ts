/**
 * Lightweight agent client helpers for Taffy.
 * Built on the Web-Standard `createTaffyClient` (no Node `Buffer` dependency),
 * so it works in Node 22+, Bun, Deno, browsers, and Edge runtimes.
 */
import {
  createTaffyClient,
  type CapabilityDoc,
  type TaffyClient,
} from '../client/index.js'
import type {
  AdPlacement,
  ClickRequest,
  ClickResponse,
  ServeResponse,
  X402TopUpResponse,
} from '../core/types.js'

export type { CapabilityDoc }

export type AgentClientOpts = {
  baseUrl: string
  /** Default publisher appId (optional) */
  appId?: string
  /** Wallet address for session-bound / x402 routes */
  wallet?: string
  /** sk_ads_… API key when issued */
  apiKey?: string
  /** Optional server-side publisher HMAC secret */
  publisherSecret?: string
  fetchImpl?: typeof fetch
}

export function createAdsAgentClient(opts: AgentClientOpts) {
  const client: TaffyClient = createTaffyClient({
    baseUrl: opts.baseUrl,
    appId: opts.appId,
    wallet: opts.wallet,
    apiKey: opts.apiKey,
    publisherSecret: opts.publisherSecret,
    fetchImpl: opts.fetchImpl,
  })

  return {
    /** Access the full typed Taffy client (campaigns, creatives, auth, etc.). */
    client,

    capabilities(): Promise<CapabilityDoc> {
      return client.agent.capabilities()
    },

    serve(appId: string, placement: AdPlacement): Promise<ServeResponse> {
      return client.ads.serve({ appId, placement })
    },

    click(body: ClickRequest): Promise<ClickResponse> {
      return client.ads.click(body)
    },

    /**
     * Challenge (no payment) or settle (with paymentPayload).
     * paymentPayload is sent as X-402-Payment base64 JSON (or raw string).
     */
    x402TopUp(args: {
      amountUsd: number
      wallet?: string
      paymentPayload?: object | string
    }): Promise<X402TopUpResponse> {
      return client.x402.topUp(args)
    },

    advertiser: client.advertiser,
    payments: client.payments,
  }
}

export type AdsAgentClient = ReturnType<typeof createAdsAgentClient>
